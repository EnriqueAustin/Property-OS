import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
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
  GRACE_DAYS,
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
  PayfastUnreachableError,
  validatePayfastItn,
  verifyPayfastSignature,
} from '../payments/utils/payfast.util';
import { toCents } from '../payments/utils/money';
import { apiPublicBaseUrl } from '../payments/utils/urls';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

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

    if (sub.payfast_token) {
      const stopped = await this.stopAtPayfast(sub.payfast_token);
      if (!stopped) {
        this.logger.error(`PayFast did not cancel subscription ${sub.id}; left active`);
        throw new BadGatewayException(
          'PayFast did not confirm the cancellation, so your plan is still active. Try again in a few minutes, or cancel it from the email PayFast sent you.',
        );
      }
    }

    sub.status = 'cancelled';
    sub.payfast_token = null;
    const saved = await this.subsRepo.save(sub);
    await this.recordEvent(saved.id, 'cancelled', {});
    return { status: saved.status };
  }

  private stopAtPayfast(token: string): Promise<boolean> {
    const creds = this.getCreds();
    return cancelPayfastSubscription(token, creds, creds.sandbox);
  }

  // -- PayFast ITN (subscription billing notifications) -----------------------

  async handleItn(body: Record<string, string>, sourceIp: string) {
    this.logger.log(`Billing ITN received from ${sourceIp}`);

    const subId = body?.m_payment_id;
    const sub = UUID.test(subId ?? '')
      ? await this.subsRepo.findOne({ where: { id: subId } })
      : null;
    if (!sub) {
      this.logger.warn('Billing ITN for an unknown subscription');
      return;
    }

    const creds = this.getCreds();
    if (!creds.merchantId || body.merchant_id !== creds.merchantId) {
      this.logger.warn(`Billing ITN for ${subId} names a different merchant, rejected`);
      return;
    }
    if (!verifyPayfastSignature(body, creds.passphrase)) {
      this.logger.error(`Billing ITN signature mismatch for subscription ${subId}, rejected`);
      return;
    }

    const planCode = isSelectablePlan(body.custom_str1 || '')
      ? (body.custom_str1 as PlanCode)
      : sub.plan_code;
    const plan = getPlan(planCode);
    const receivedCents = toCents(body.amount_gross);
    // A renewal keeps the price the customer signed up at, even after the plan price changes.
    const renewal = !!sub.payfast_token && body.token === sub.payfast_token;
    const amountValid =
      receivedCents > 0 &&
      (receivedCents === plan.amountCents || (renewal && receivedCents === sub.amount_cents));
    if (body.payment_status === 'COMPLETE' && !amountValid) {
      this.logger.error(
        `Billing ITN amount mismatch for subscription ${subId}: expected ${plan.amountCents}c, got ${body.amount_gross}, rejected`,
      );
      return;
    }

    let genuine: boolean;
    try {
      genuine = await validatePayfastItn(body, creds.sandbox);
    } catch (err) {
      if (!(err instanceof PayfastUnreachableError)) throw err;
      this.logger.error(`Could not check billing ITN for ${subId} with PayFast: ${err.message}`);
      throw new ServiceUnavailableException('PayFast could not be reached to check this notification');
    }
    if (!genuine) {
      this.logger.warn(`PayFast did not recognise the billing ITN for ${subId}, rejected`);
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
        .andWhere("e.payload ->> 'payment_status' = :status", { status: body.payment_status })
        .getOne();
      if (already) {
        this.logger.log(
          `Billing ITN replay for subscription ${subId} (pf ${pfPaymentId}) — ignored`,
        );
        return;
      }
    }

    const status = body.payment_status;
    const token = body.token || null;

    if (status === 'COMPLETE' && token && (await this.wasReplaced(sub, token))) {
      await this.recordEvent(sub.id, 'payfast_itn', { pf_payment_id: pfPaymentId, payment_status: status, token });
      const stopped = await this.stopAtPayfast(token);
      this.logger.error(
        `Subscription ${subId} was charged on a plan the customer had left. Refund it in the PayFast dashboard${stopped ? '' : ', and cancel it there'}.`,
      );
      return;
    }

    if (status === 'COMPLETE') {
      const periodEnd = new Date();
      periodEnd.setMonth(periodEnd.getMonth() + 1);
      sub.status = 'active';
      sub.plan_code = plan.code;
      sub.amount_cents = receivedCents;
      sub.current_period_end = periodEnd;
      const replaced = token && sub.payfast_token && sub.payfast_token !== token ? sub.payfast_token : null;
      if (token) sub.payfast_token = token;
      await this.subsRepo.save(sub);
      await this.recordEvent(sub.id, 'payfast_itn', {
        pf_payment_id: pfPaymentId,
        payment_status: status,
        plan_code: plan.code,
        token,
      });
      if (replaced && !(await this.stopAtPayfast(replaced))) {
        this.logger.error(
          `Subscription ${subId} changed plan, but PayFast did not cancel the old one. Cancel it in the PayFast dashboard.`,
        );
        await this.recordEvent(sub.id, 'old_subscription_still_active', { token: replaced });
      }
      this.logger.log(`Subscription ${subId} activated on ${plan.code} via PayFast`);
      return;
    }

    if (status === 'CANCELLED') {
      // A plan change cancels the old subscription, which must not end the new one.
      if (token && token === sub.payfast_token) {
        sub.status = 'cancelled';
        sub.payfast_token = null;
        await this.subsRepo.save(sub);
      }
      await this.recordEvent(sub.id, 'payfast_itn', {
        pf_payment_id: pfPaymentId,
        payment_status: status,
      });
      return;
    }

    if (status === 'FAILED') {
      const current = !token || !sub.payfast_token || token === sub.payfast_token;
      if (current) {
        sub.status = 'past_due';
        await this.subsRepo.save(sub);
      }
      await this.recordEvent(sub.id, 'payfast_itn', {
        pf_payment_id: pfPaymentId,
        payment_status: status,
      });
      if (current) await this.sendPaymentFailedEmail(sub.user_id);
      return;
    }

    // Any other (e.g. PENDING) — record for history only.
    await this.recordEvent(sub.id, 'payfast_itn', {
      pf_payment_id: pfPaymentId,
      payment_status: status,
    });
  }

  /** True for a renewal of a subscription that an earlier plan change could not cancel. */
  private async wasReplaced(sub: Subscription, token: string): Promise<boolean> {
    if (!sub.payfast_token || token === sub.payfast_token) return false;
    const event = await this.eventsRepo
      .createQueryBuilder('e')
      .where('e.subscription_id = :subId', { subId: sub.id })
      .andWhere('e.type = :type', { type: 'old_subscription_still_active' })
      .andWhere("e.payload ->> 'token' = :token", { token })
      .getOne();
    return !!event;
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

  async sendTrialEndedEmail(userId: string) {
    const user = await this.usersRepo.findOne({ where: { id: userId } });
    if (!user) return;
    await this.email.send({
      to: user.email,
      subject: 'Your PropertyOS trial has ended',
      html: `<p>Hi ${this.escape(user.first_name)},</p>
        <p>Your PropertyOS free trial has ended. Choose a plan on the Billing page within
        ${GRACE_DAYS} days to keep taking bookings. Your data is safe either way.</p>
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
