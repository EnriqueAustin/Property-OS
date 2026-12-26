import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import { Subscription } from './entities/subscription.entity';
import { BillingEvent } from './entities/billing-event.entity';
import { User } from '../users/entities/user.entity';
import { EmailProvider } from '../notifications/providers/email.provider';
import { PlanLimitsService } from './plan-limits.service';
import {
  getPlan,
  isSelectablePlan,
  PLANS,
  PlanCode,
  SELECTABLE_PLANS,
  TRIAL_DAYS,
} from './plans';
import {
  buildPayfastSubscriptionUrl,
  cancelPayfastSubscription,
} from './utils/billing-payfast.util';
import {
  isValidPayfastHost,
  validatePayfastItn,
  verifyPayfastSignature,
} from '../payments/utils/payfast.util';
import { apiPublicBaseUrl } from '../payments/utils/urls';

interface PayfastCreds {
  merchantId: string;
  merchantKey: string;
  passphrase: string | null;
  sandbox: boolean;
}

@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);

  constructor(
    @InjectRepository(Subscription)
    private readonly subsRepo: Repository<Subscription>,
    @InjectRepository(BillingEvent)
    private readonly eventsRepo: Repository<BillingEvent>,
    @InjectRepository(User)
    private readonly usersRepo: Repository<User>,
    private readonly planLimits: PlanLimitsService,
    private readonly email: EmailProvider,
    private readonly config: ConfigService,
  ) {}

  // -- Subscription lifecycle helpers -----------------------------------------

  /** Ensure the account has a subscription; create a 14-day trial if not. */
  async ensureSubscription(userId: string): Promise<Subscription> {
    const existing = await this.subsRepo.findOne({ where: { user_id: userId } });
    if (existing) return existing;

    const trialEnds = new Date();
    trialEnds.setDate(trialEnds.getDate() + TRIAL_DAYS);

    const sub = this.subsRepo.create({
      user_id: userId,
      plan_code: 'trial',
      status: 'trialing',
      trial_ends_at: trialEnds,
      current_period_end: null,
      amount_cents: 0,
      payfast_token: null,
    });

    try {
      const saved = await this.subsRepo.save(sub);
      await this.recordEvent(saved.id, 'trial_started', {
        trial_ends_at: trialEnds.toISOString(),
      });
      return saved;
    } catch {
      // Lost a race to create the unique (user_id) row — return the winner.
      const winner = await this.subsRepo.findOne({ where: { user_id: userId } });
      if (winner) return winner;
      throw new BadRequestException('Could not create subscription');
    }
  }

  // -- Read model -------------------------------------------------------------

  async getSubscriptionView(userId: string) {
    const sub = await this.ensureSubscription(userId);
    const plan = getPlan(sub.plan_code);
    const usage = await this.planLimits.getUsage(userId);

    const now = Date.now();
    const trialDaysRemaining =
      sub.status === 'trialing' && sub.trial_ends_at
        ? Math.max(
            0,
            Math.ceil(
              (new Date(sub.trial_ends_at).getTime() - now) /
                (1000 * 60 * 60 * 24),
            ),
          )
        : null;

    return {
      plan: {
        code: plan.code,
        name: plan.name,
        amountCents: plan.amountCents,
      },
      status: sub.status,
      trialEndsAt: sub.trial_ends_at,
      trialDaysRemaining,
      currentPeriodEnd: sub.current_period_end,
      amountCents: sub.amount_cents,
      usage: (['properties', 'rooms', 'staff', 'channels'] as const).map(
        (key) => ({
          key,
          usage: usage[key],
          limit: plan.limits[key],
        }),
      ),
    };
  }

  getPlans() {
    return SELECTABLE_PLANS.map((p) => ({
      code: p.code,
      name: p.name,
      amountCents: p.amountCents,
      limits: p.limits,
    }));
  }

  // -- Checkout (subscribe / change plan) -------------------------------------

  async checkout(userId: string, planCode: string) {
    if (!isSelectablePlan(planCode)) {
      throw new BadRequestException('Unknown or non-purchasable plan');
    }
    const plan = PLANS[planCode as PlanCode];
    const sub = await this.ensureSubscription(userId);
    const user = await this.usersRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    const creds = this.getCreds();
    if (!creds.merchantId || !creds.merchantKey) {
      throw new BadRequestException(
        'Billing is not configured. Please contact support.',
      );
    }

    // B16/C3: FRONTEND_URL is the web origin (APP_URL kept as a legacy fallback);
    // notify_url must include the API's global /api prefix.
    const appUrl = (
      this.config.get<string>('FRONTEND_URL') ||
      this.config.get<string>('APP_URL') ||
      'http://localhost:3000'
    ).replace(/\/+$/, '');
    const apiUrl = apiPublicBaseUrl(this.config);

    const { url } = buildPayfastSubscriptionUrl(
      {
        merchant_id: creds.merchantId,
        merchant_key: creds.merchantKey,
        return_url: `${appUrl}/dashboard/billing?checkout=success`,
        cancel_url: `${appUrl}/dashboard/billing?checkout=cancelled`,
        notify_url: `${apiUrl}/billing/payfast/itn`,
        name_first: user.first_name || 'Owner',
        name_last: user.last_name || '',
        email_address: user.email,
        m_payment_id: sub.id,
        amount: (plan.amountCents / 100).toFixed(2),
        item_name: `PropertyOS ${plan.name} plan`,
        item_description: `${plan.name} monthly subscription`,
        subscription_type: '1',
        frequency: '3', // monthly
        cycles: '0', // indefinite until cancelled
        custom_str1: plan.code,
        custom_str2: userId,
      },
      creds.passphrase,
      creds.sandbox,
    );

    await this.recordEvent(sub.id, 'checkout_initiated', {
      plan_code: plan.code,
      amount_cents: plan.amountCents,
    });

    return {
      redirectUrl: url,
      planCode: plan.code,
      amountCents: plan.amountCents,
      sandbox: creds.sandbox,
    };
  }

  // -- Cancel -----------------------------------------------------------------

  async cancel(userId: string) {
    const sub = await this.subsRepo.findOne({ where: { user_id: userId } });
    if (!sub) throw new NotFoundException('No subscription to cancel');

    const creds = this.getCreds();
    let remoteCancelled = false;
    if (sub.payfast_token) {
      remoteCancelled = await cancelPayfastSubscription(
        sub.payfast_token,
        {
          merchantId: creds.merchantId,
          merchantKey: creds.merchantKey,
          passphrase: creds.passphrase,
        },
        creds.sandbox,
      );
      if (!remoteCancelled) {
        this.logger.warn(
          `PayFast remote cancel failed for subscription ${sub.id}; marking cancelled locally anyway`,
        );
      }
    }

    sub.status = 'cancelled';
    const saved = await this.subsRepo.save(sub);
    await this.recordEvent(saved.id, 'cancelled', {
      remote_cancelled: remoteCancelled,
    });
    return { status: saved.status, remoteCancelled };
  }

  // -- PayFast ITN (subscription billing notifications) -----------------------

  async handleItn(body: Record<string, string>, sourceIp: string) {
    this.logger.log(`Billing ITN received from ${sourceIp}`);

    const subId = body.m_payment_id;
    if (!subId) {
      this.logger.warn('Billing ITN missing m_payment_id');
      return;
    }

    const sub = await this.subsRepo.findOne({ where: { id: subId } });
    if (!sub) {
      this.logger.warn(`Billing ITN for unknown subscription: ${subId}`);
      return;
    }

    const creds = this.getCreds();
    const nodeEnv =
      this.config.get<string>('NODE_ENV') || process.env.NODE_ENV;
    const isProduction = nodeEnv === 'production';
    const allowIpSkip = !isProduction || creds.sandbox === true;
    if (!allowIpSkip && !isValidPayfastHost(sourceIp)) {
      this.logger.warn(`Billing ITN rejected: invalid source IP ${sourceIp}`);
      return;
    }

    // Signature. A bad signature is logged and rejected, never applied.
    if (!verifyPayfastSignature(body, creds.passphrase)) {
      this.logger.warn(
        `Billing ITN signature mismatch for subscription ${subId} — rejected`,
      );
      return;
    }

    // The plan this payment is for (falls back to the stored plan).
    const planCode = isSelectablePlan(body.custom_str1 || '')
      ? (body.custom_str1 as PlanCode)
      : (sub.plan_code as PlanCode);
    const plan = getPlan(planCode);

    // Amount must match the plan price exactly (compare in cents).
    const grossRaw = body.amount_gross;
    if (grossRaw === undefined || grossRaw === null || grossRaw === '') {
      this.logger.warn(
        `Billing ITN missing amount_gross for subscription ${subId} — rejected`,
      );
      return;
    }
    const receivedCents = Math.round(Number(grossRaw) * 100);
    if (
      !Number.isFinite(receivedCents) ||
      receivedCents !== plan.amountCents
    ) {
      this.logger.warn(
        `Billing ITN amount mismatch for subscription ${subId}: expected ${plan.amountCents}c, got ${grossRaw} — rejected`,
      );
      return;
    }

    // Server-to-server validation with PayFast.
    const serverValidated = await validatePayfastItn(body, creds.sandbox);
    if (!serverValidated) {
      this.logger.warn(
        `Billing ITN server validation failed for subscription ${subId} — rejected`,
      );
      return;
    }

    // Idempotency: a given pf_payment_id is processed exactly once.
    const pfPaymentId = body.pf_payment_id || null;
    if (pfPaymentId) {
      const already = await this.eventsRepo
        .createQueryBuilder('e')
        .where('e.subscription_id = :subId', { subId })
        .andWhere('e.type = :type', { type: 'payfast_itn' })
        .andWhere("e.payload ->> 'pf_payment_id' = :pf", { pf: pfPaymentId })
        .getOne();
      if (already) {
        this.logger.log(
          `Billing ITN replay for subscription ${subId} (pf ${pfPaymentId}) — ignored`,
        );
        return;
      }
    }

    const status = body.payment_status;
    const token = body.token || body.m_payment_id;

    if (status === 'COMPLETE') {
      const periodEnd = new Date();
      periodEnd.setMonth(periodEnd.getMonth() + 1);
      sub.status = 'active';
      sub.plan_code = plan.code;
      sub.amount_cents = plan.amountCents;
      sub.current_period_end = periodEnd;
      if (body.token) sub.payfast_token = body.token;
      await this.subsRepo.save(sub);
      await this.recordEvent(sub.id, 'payfast_itn', {
        pf_payment_id: pfPaymentId,
        payment_status: status,
        plan_code: plan.code,
        token,
      });
      this.logger.log(
        `Subscription ${subId} activated on ${plan.code} via PayFast`,
      );
      return;
    }

    if (status === 'FAILED' || status === 'CANCELLED') {
      sub.status = 'past_due';
      await this.subsRepo.save(sub);
      await this.recordEvent(sub.id, 'payfast_itn', {
        pf_payment_id: pfPaymentId,
        payment_status: status,
      });
      await this.sendPaymentFailedEmail(sub.user_id);
      return;
    }

    // Any other (e.g. PENDING) — record for history only.
    await this.recordEvent(sub.id, 'payfast_itn', {
      pf_payment_id: pfPaymentId,
      payment_status: status,
    });
  }

  // -- Emails -----------------------------------------------------------------

  async sendTrialEndingEmail(userId: string, daysRemaining: number) {
    const user = await this.usersRepo.findOne({ where: { id: userId } });
    if (!user) return;
    await this.email.send({
      to: user.email,
      subject: `Your PropertyOS trial ends in ${daysRemaining} day(s)`,
      html: `<p>Hi ${this.escape(user.first_name)},</p>
        <p>Your PropertyOS free trial ends in <strong>${daysRemaining} day(s)</strong>.
        To keep managing your properties without interruption, choose a plan from the
        Billing page.</p>
        <p>Thanks,<br/>The PropertyOS team</p>`,
    });
  }

  async sendPaymentFailedEmail(userId: string) {
    const user = await this.usersRepo.findOne({ where: { id: userId } });
    if (!user) return;
    await this.email.send({
      to: user.email,
      subject: 'PropertyOS payment failed',
      html: `<p>Hi ${this.escape(user.first_name)},</p>
        <p>We could not process your most recent PropertyOS subscription payment.
        Please update your billing details on the Billing page to avoid your account
        being suspended.</p>
        <p>Thanks,<br/>The PropertyOS team</p>`,
    });
  }

  async sendSuspendedEmail(userId: string) {
    const user = await this.usersRepo.findOne({ where: { id: userId } });
    if (!user) return;
    await this.email.send({
      to: user.email,
      subject: 'Your PropertyOS account has been suspended',
      html: `<p>Hi ${this.escape(user.first_name)},</p>
        <p>Your PropertyOS account has been suspended because your subscription remains
        unpaid. Your data is safe. Settle your subscription on the Billing page to
        restore full access.</p>
        <p>Thanks,<br/>The PropertyOS team</p>`,
    });
  }

  // -- Internals --------------------------------------------------------------

  async recordEvent(
    subscriptionId: string,
    type: string,
    payload: Record<string, any>,
  ) {
    const event = this.eventsRepo.create({
      subscription_id: subscriptionId,
      type,
      payload,
    });
    return this.eventsRepo.save(event);
  }

  getCreds(): PayfastCreds {
    return {
      merchantId:
        this.config.get<string>('BILLING_PAYFAST_MERCHANT_ID') || '',
      merchantKey:
        this.config.get<string>('BILLING_PAYFAST_MERCHANT_KEY') || '',
      passphrase:
        this.config.get<string>('BILLING_PAYFAST_PASSPHRASE') || null,
      sandbox:
        (this.config.get<string>('BILLING_PAYFAST_SANDBOX') ??
          'true') === 'true',
    };
  }

  private escape(value: string | null | undefined): string {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
}
