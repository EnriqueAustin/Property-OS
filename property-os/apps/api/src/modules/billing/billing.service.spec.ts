import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { BillingService } from './billing.service';
import { BillingLifecycleService } from './billing-lifecycle.service';
import { PlanLimitsService } from './plan-limits.service';
import { Subscription } from './entities/subscription.entity';
import { BillingEvent } from './entities/billing-event.entity';
import { User } from '../users/entities/user.entity';
import { EmailProvider } from '../notifications/providers/email.provider';
import { PLANS } from './plans';

// Keep the real signature verification, stub the network validation POST.
jest.mock('../payments/utils/payfast.util', () => {
  const actual = jest.requireActual('../payments/utils/payfast.util');
  return { ...actual, validatePayfastItn: jest.fn() };
});
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { validatePayfastItn } = require('../payments/utils/payfast.util');
const mockValidateItn = validatePayfastItn as jest.Mock;

jest.mock('./utils/billing-payfast.util', () => ({
  ...jest.requireActual('./utils/billing-payfast.util'),
  cancelPayfastSubscription: jest.fn(),
}));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { cancelPayfastSubscription } = require('./utils/billing-payfast.util');
const mockCancel = cancelPayfastSubscription as jest.Mock;

const PASSPHRASE = 'test-pass';

function signItn(body: Record<string, string>): string {
  // Written out again from PayFast's rules (posted order, blanks kept, PHP urlencode) rather than using the app's own helper.
  const php = (v: string) =>
    encodeURIComponent(v).replace(/%20/g, '+').replace(/[!'()*~]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  const paramString = Object.entries(body)
    .filter(([k]) => k !== 'signature')
    .map(([k, v]) => `${k}=${php(v)}`)
    .join('&');
  return crypto
    .createHash('md5')
    .update(`${paramString}&passphrase=${encodeURIComponent(PASSPHRASE)}`)
    .digest('hex');
}

const configValues: Record<string, string> = {
  NODE_ENV: 'test',
  BILLING_PAYFAST_MERCHANT_ID: 'm-1',
  BILLING_PAYFAST_MERCHANT_KEY: 'k-1',
  BILLING_PAYFAST_PASSPHRASE: PASSPHRASE,
  BILLING_PAYFAST_SANDBOX: 'true',
  APP_URL: 'http://localhost:3000',
  API_URL: 'http://localhost:3001',
};

function makeQb(getOneResult: any) {
  return {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getOne: jest.fn().mockResolvedValue(getOneResult),
  };
}

describe('BillingService', () => {
  let service: BillingService;
  let subsRepo: any;
  let eventsRepo: any;
  let usersRepo: any;
  let planLimits: any;
  let email: any;

  beforeEach(async () => {
    mockValidateItn.mockResolvedValue(true);

    subsRepo = {
      findOne: jest.fn(),
      create: jest.fn((d) => d),
      save: jest.fn((d) => Promise.resolve({ id: d.id || '22222222-2222-4222-8222-222222222222', ...d })),
    };
    eventsRepo = {
      create: jest.fn((d) => d),
      save: jest.fn((d) => Promise.resolve({ id: 'evt-1', ...d })),
      createQueryBuilder: jest.fn(() => makeQb(null)),
    };
    usersRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 'user-1',
        email: 'owner@example.com',
        first_name: 'Olivia',
        last_name: 'Owner',
      }),
    };
    planLimits = { getUsage: jest.fn(), getOwnerUserId: jest.fn() };
    email = { send: jest.fn().mockResolvedValue({ success: true }) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BillingService,
        { provide: getRepositoryToken(Subscription), useValue: subsRepo },
        { provide: getRepositoryToken(BillingEvent), useValue: eventsRepo },
        { provide: getRepositoryToken(User), useValue: usersRepo },
        { provide: PlanLimitsService, useValue: planLimits },
        { provide: EmailProvider, useValue: email },
        {
          provide: ConfigService,
          useValue: { get: (k: string) => configValues[k] },
        },
      ],
    }).compile();

    service = module.get(BillingService);
  });

  describe('ensureSubscription', () => {
    it('creates a 14-day trial when none exists', async () => {
      subsRepo.findOne.mockResolvedValue(null);
      const sub = await service.ensureSubscription('user-1');
      expect(sub.status).toBe('trialing');
      expect(sub.plan_code).toBe('trial');
      expect(sub.trial_ends_at).toBeInstanceOf(Date);
      const days = Math.round(
        (sub.trial_ends_at!.getTime() - Date.now()) / (1000 * 60 * 60 * 24),
      );
      expect(days).toBe(14);
    });

    it('returns the existing subscription', async () => {
      const existing = { id: '22222222-2222-4222-8222-222222222222', user_id: 'user-1', status: 'active' };
      subsRepo.findOne.mockResolvedValue(existing);
      const sub = await service.ensureSubscription('user-1');
      expect(sub).toBe(existing);
      expect(subsRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('cancel', () => {
    const active = () => ({ id: '22222222-2222-4222-8222-222222222222', user_id: 'user-1', status: 'active', payfast_token: 'tok-1' });

    it('keeps the plan active when PayFast does not confirm', async () => {
      mockCancel.mockReset().mockResolvedValue(false);
      subsRepo.findOne.mockResolvedValue(active());
      await expect(service.cancel('user-1')).rejects.toMatchObject({ status: 502 });
      expect(subsRepo.save).not.toHaveBeenCalled();
    });

    it('cancels once PayFast confirms', async () => {
      mockCancel.mockReset().mockResolvedValue(true);
      subsRepo.findOne.mockResolvedValue(active());
      expect(await service.cancel('user-1')).toEqual({ status: 'cancelled' });
    });
  });

  describe('handlePayfast ITN', () => {
    const baseSub = () => ({
      id: '22222222-2222-4222-8222-222222222222',
      user_id: 'user-1',
      plan_code: 'trial',
      status: 'trialing',
      amount_cents: 0,
      payfast_token: null,
    });

    function completeBody() {
      const body: Record<string, string> = {
        m_payment_id: '22222222-2222-4222-8222-222222222222',
        merchant_id: 'm-1',
        pf_payment_id: 'pf-123',
        payment_status: 'COMPLETE',
        amount_gross: (PLANS.professional.amountCents / 100).toFixed(2),
        custom_str1: 'professional',
        custom_str2: 'user-1',
        token: 'tok-abc',
      };
      body.signature = signItn(body);
      return body;
    }

    it('activates the subscription on a valid COMPLETE ITN', async () => {
      subsRepo.findOne.mockResolvedValue(baseSub());
      await service.handleItn(completeBody(), '127.0.0.1');

      const saved = subsRepo.save.mock.calls[0][0];
      expect(saved.status).toBe('active');
      expect(saved.plan_code).toBe('professional');
      expect(saved.amount_cents).toBe(PLANS.professional.amountCents);
      expect(saved.payfast_token).toBe('tok-abc');
      expect(saved.current_period_end).toBeInstanceOf(Date);
    });

    it('is idempotent: a replayed ITN (already logged) is ignored', async () => {
      subsRepo.findOne.mockResolvedValue(baseSub());
      // Idempotency lookup finds a prior billing_event for this pf_payment_id.
      eventsRepo.createQueryBuilder.mockReturnValue(makeQb({ id: 'evt-prev' }));

      await service.handleItn(completeBody(), '127.0.0.1');

      expect(subsRepo.save).not.toHaveBeenCalled();
    });

    it('rejects a bad signature without mutating the subscription', async () => {
      subsRepo.findOne.mockResolvedValue(baseSub());
      const body = completeBody();
      body.signature = 'deadbeef';
      await service.handleItn(body, '127.0.0.1');
      expect(subsRepo.save).not.toHaveBeenCalled();
    });

    it('rejects an amount that does not match the plan price', async () => {
      subsRepo.findOne.mockResolvedValue(baseSub());
      const body: Record<string, string> = {
        m_payment_id: '22222222-2222-4222-8222-222222222222',
        merchant_id: 'm-1',
        pf_payment_id: 'pf-999',
        payment_status: 'COMPLETE',
        amount_gross: '1.00',
        custom_str1: 'professional',
      };
      body.signature = signItn(body);
      await service.handleItn(body, '127.0.0.1');
      expect(subsRepo.save).not.toHaveBeenCalled();
    });

    it('stops the old PayFast subscription when the customer changes plan', async () => {
      mockCancel.mockReset().mockResolvedValue(true);
      subsRepo.findOne.mockResolvedValue({ ...baseSub(), status: 'active', payfast_token: 'tok-old' });
      await service.handleItn(completeBody(), '127.0.0.1');
      expect(subsRepo.save.mock.calls[0][0].payfast_token).toBe('tok-abc');
      expect(mockCancel).toHaveBeenCalledWith('tok-old', expect.anything(), true);
    });

    it('keeps the new plan when a subscription it replaced is charged again', async () => {
      mockCancel.mockReset().mockResolvedValue(true);
      subsRepo.findOne.mockResolvedValue({ ...baseSub(), status: 'active', payfast_token: 'tok-new' });
      eventsRepo.createQueryBuilder
        .mockReturnValueOnce(makeQb(null))
        .mockReturnValueOnce(makeQb({ id: 'evt-old' }));
      await service.handleItn(completeBody(), '127.0.0.1');
      expect(subsRepo.save).not.toHaveBeenCalled();
      expect(mockCancel).toHaveBeenCalledTimes(1);
      expect(mockCancel).toHaveBeenCalledWith('tok-abc', expect.anything(), true);
    });

    it('ignores a failed charge on a subscription that is not the current one', async () => {
      subsRepo.findOne.mockResolvedValue({ ...baseSub(), status: 'active', payfast_token: 'tok-new' });
      const body: Record<string, string> = { ...completeBody(), payment_status: 'FAILED' };
      delete body.signature;
      body.signature = signItn(body);
      await service.handleItn(body, '127.0.0.1');
      expect(subsRepo.save).not.toHaveBeenCalled();
      expect(email.send).not.toHaveBeenCalled();
    });

    it('does not end the new plan when PayFast reports the old one cancelled', async () => {
      subsRepo.findOne.mockResolvedValue({ ...baseSub(), status: 'active', payfast_token: 'tok-new' });
      const body: Record<string, string> = {
        m_payment_id: '22222222-2222-4222-8222-222222222222',
        payment_status: 'CANCELLED',
        merchant_id: 'm-1',
        token: 'tok-old',
        amount_gross: '',
      };
      body.signature = signItn(body);
      await service.handleItn(body, '127.0.0.1');
      expect(subsRepo.save).not.toHaveBeenCalled();
    });

    it('marks past_due and emails on a FAILED ITN', async () => {
      subsRepo.findOne.mockResolvedValue(baseSub());
      const body: Record<string, string> = {
        m_payment_id: '22222222-2222-4222-8222-222222222222',
        merchant_id: 'm-1',
        pf_payment_id: 'pf-fail',
        payment_status: 'FAILED',
        amount_gross: (PLANS.professional.amountCents / 100).toFixed(2),
        custom_str1: 'professional',
      };
      body.signature = signItn(body);
      await service.handleItn(body, '127.0.0.1');
      expect(subsRepo.save.mock.calls[0][0].status).toBe('past_due');
      expect(email.send).toHaveBeenCalled();
    });
  });
});

describe('BillingLifecycleService', () => {
  let lifecycle: BillingLifecycleService;
  let subsRepo: any;
  let eventsRepo: any;
  let billing: any;

  beforeEach(async () => {
    subsRepo = { find: jest.fn(), save: jest.fn((d) => Promise.resolve(d)) };
    eventsRepo = { createQueryBuilder: jest.fn(() => makeQb(null)) };
    billing = {
      sendTrialEndingEmail: jest.fn(),
      sendPaymentFailedEmail: jest.fn(),
      sendTrialEndedEmail: jest.fn(),
      sendSuspendedEmail: jest.fn(),
      recordEvent: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BillingLifecycleService,
        { provide: getRepositoryToken(Subscription), useValue: subsRepo },
        { provide: getRepositoryToken(BillingEvent), useValue: eventsRepo },
        { provide: BillingService, useValue: billing },
      ],
    }).compile();

    lifecycle = module.get(BillingLifecycleService);
  });

  it('moves expired trials to past_due', async () => {
    subsRepo.find.mockResolvedValue([
      { id: '22222222-2222-4222-8222-222222222222', user_id: 'user-1', status: 'trialing', trial_ends_at: new Date() },
    ]);
    await lifecycle.expireTrials();
    expect(subsRepo.save.mock.calls[0][0].status).toBe('past_due');
    expect(billing.sendTrialEndedEmail).toHaveBeenCalledWith('user-1');
  });

  it('suspends past_due subscriptions beyond the grace period', async () => {
    subsRepo.find.mockResolvedValue([
      { id: 'sub-2', user_id: 'user-2', status: 'past_due' },
    ]);
    await lifecycle.suspendOverdue();
    expect(subsRepo.save.mock.calls[0][0].status).toBe('suspended');
    expect(billing.sendSuspendedEmail).toHaveBeenCalledWith('user-2');
  });

  it('ends a cancelled plan only once its paid time is over', async () => {
    const day = 24 * 60 * 60 * 1000;
    subsRepo.find.mockResolvedValue([
      { id: 'over', user_id: 'user-4', status: 'cancelled', current_period_end: new Date(Date.now() - day) },
      { id: 'paid', user_id: 'user-5', status: 'cancelled', current_period_end: new Date(Date.now() + day) },
    ]);
    await lifecycle.endCancelledPlans();
    expect(subsRepo.save).toHaveBeenCalledTimes(1);
    expect(subsRepo.save.mock.calls[0][0]).toMatchObject({ id: 'over', status: 'suspended' });
  });

  it('emails owners whose trial is ending, once', async () => {
    subsRepo.find.mockResolvedValue([
      {
        id: 'sub-3',
        user_id: 'user-3',
        status: 'trialing',
        trial_ends_at: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
      },
    ]);
    await lifecycle.notifyEndingTrials();
    expect(billing.sendTrialEndingEmail).toHaveBeenCalledWith('user-3', expect.any(Number));
    expect(billing.recordEvent).toHaveBeenCalledWith(
      'sub-3',
      'trial_ending_notified',
      expect.any(Object),
    );
  });
});
