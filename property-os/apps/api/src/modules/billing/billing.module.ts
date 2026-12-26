import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { APP_GUARD } from '@nestjs/core';
import { Subscription } from './entities/subscription.entity';
import { BillingEvent } from './entities/billing-event.entity';
import { User } from '../users/entities/user.entity';
import { BillingService } from './billing.service';
import { BillingController } from './billing.controller';
import { PlanLimitsService } from './plan-limits.service';
import { BillingLifecycleService } from './billing-lifecycle.service';
import { SubscriptionGuard } from './guards/subscription.guard';
import { PlanLimitGuard } from './guards/plan-limit.guard';
import { EmailProvider } from '../notifications/providers/email.provider';

/**
 * SaaS billing layer: subscriptions, plan limits, PayFast recurring checkout,
 * dunning/lifecycle and the two global guards that enforce suspension (402) and
 * per-plan creation limits (403).
 */
@Module({
  imports: [TypeOrmModule.forFeature([Subscription, BillingEvent, User])],
  providers: [
    BillingService,
    PlanLimitsService,
    BillingLifecycleService,
    EmailProvider,
    {
      provide: APP_GUARD,
      useClass: SubscriptionGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PlanLimitGuard,
    },
  ],
  controllers: [BillingController],
  exports: [BillingService, PlanLimitsService],
})
export class BillingModule {}
