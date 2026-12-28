import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { Subscription } from './entities/subscription.entity';
import { BillingEvent } from './entities/billing-event.entity';
import { BillingService } from './billing.service';
import { GRACE_DAYS } from './plans';
import { runExclusive } from '../../common/locks/lock.service';

const RENEWAL_LATE_DAYS = 5;

/**
 * Daily billing housekeeping:
 *  - trials ending within 3 days get a reminder email (once)
 *  - expired trials and unpaid renewals become past_due
 *  - past_due beyond the grace period, and cancelled plans whose paid time is over, are suspended
 */
@Injectable()
export class BillingLifecycleService {
  private readonly logger = new Logger(BillingLifecycleService.name);

  constructor(
    @InjectRepository(Subscription)
    private readonly subsRepo: Repository<Subscription>,
    @InjectRepository(BillingEvent)
    private readonly eventsRepo: Repository<BillingEvent>,
    private readonly billing: BillingService,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_2AM)
  async runDaily() {
    await runExclusive('cron:billing-lifecycle', 30 * 60 * 1000, async () => {
      await this.notifyEndingTrials();
      await this.expireTrials();
      await this.flagUnpaidRenewals();
      await this.endCancelledPlans();
      await this.suspendOverdue();
    });
  }

  /** Email owners whose trial ends within 3 days (once per trial). */
  async notifyEndingTrials() {
    const soon = new Date();
    soon.setDate(soon.getDate() + 3);

    const trials = await this.subsRepo.find({
      where: { status: 'trialing', trial_ends_at: LessThan(soon) },
    });

    for (const sub of trials) {
      if (!sub.trial_ends_at) continue;
      const already = await this.eventsRepo
        .createQueryBuilder('e')
        .where('e.subscription_id = :id', { id: sub.id })
        .andWhere('e.type = :type', { type: 'trial_ending_notified' })
        .getOne();
      if (already) continue;

      const daysRemaining = Math.max(
        0,
        Math.ceil(
          (new Date(sub.trial_ends_at).getTime() - Date.now()) /
            (1000 * 60 * 60 * 24),
        ),
      );
      await this.billing.sendTrialEndingEmail(sub.user_id, daysRemaining);
      await this.billing.recordEvent(sub.id, 'trial_ending_notified', {
        days_remaining: daysRemaining,
      });
      this.logger.log(`Trial-ending email sent for subscription ${sub.id}`);
    }
  }

  /** Move trials whose trial_ends_at has passed to past_due. */
  async expireTrials() {
    const now = new Date();
    const expired = await this.subsRepo.find({
      where: { status: 'trialing', trial_ends_at: LessThan(now) },
    });

    for (const sub of expired) {
      sub.status = 'past_due';
      await this.subsRepo.save(sub);
      await this.billing.recordEvent(sub.id, 'trial_expired', {});
      await this.billing.sendTrialEndedEmail(sub.user_id);
      this.logger.log(`Trial expired -> past_due for subscription ${sub.id}`);
    }
  }

  /** Paid plans whose renewal never arrived. PayFast retries a failed card for a few days first. */
  async flagUnpaidRenewals() {
    const cutoff = new Date(Date.now() - RENEWAL_LATE_DAYS * 24 * 60 * 60 * 1000);
    const late = await this.subsRepo.find({
      where: { status: 'active', current_period_end: LessThan(cutoff) },
    });
    for (const sub of late) {
      sub.status = 'past_due';
      await this.subsRepo.save(sub);
      await this.billing.recordEvent(sub.id, 'renewal_missing', {});
      await this.billing.sendPaymentFailedEmail(sub.user_id);
      this.logger.log(`Renewal missing -> past_due for subscription ${sub.id}`);
    }
  }

  /** A cancelled plan keeps working until the end of the time already paid for. */
  async endCancelledPlans() {
    const now = Date.now();
    const cancelled = await this.subsRepo.find({ where: { status: 'cancelled' } });
    for (const sub of cancelled) {
      const until = sub.current_period_end ?? sub.trial_ends_at;
      if (until && new Date(until).getTime() > now) continue;
      sub.status = 'suspended';
      await this.subsRepo.save(sub);
      await this.billing.recordEvent(sub.id, 'suspended', { reason: 'cancelled' });
      await this.billing.sendSuspendedEmail(sub.user_id);
    }
  }

  /** Suspend accounts that have been past_due longer than the grace period. */
  async suspendOverdue() {
    const cutoff = new Date(Date.now() - GRACE_DAYS * 24 * 60 * 60 * 1000);
    // updated_at approximates when the subscription entered past_due.
    const overdue = await this.subsRepo.find({
      where: { status: 'past_due', updated_at: LessThan(cutoff) },
    });

    for (const sub of overdue) {
      sub.status = 'suspended';
      await this.subsRepo.save(sub);
      await this.billing.recordEvent(sub.id, 'suspended', {});
      await this.billing.sendSuspendedEmail(sub.user_id);
      this.logger.log(`Suspended subscription ${sub.id} after grace period`);
    }
  }
}
