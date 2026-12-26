import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { PlanLimitsService } from './plan-limits.service';
import { Subscription } from './entities/subscription.entity';
import { PLANS } from './plans';

describe('PlanLimitsService', () => {
  let service: PlanLimitsService;
  let subsRepo: any;
  let dataSource: any;

  function withUsage(usage: {
    properties: number;
    rooms: number;
    staff: number;
    channels: number;
  }) {
    // getUsage runs four queries in order: properties, rooms, staff, channels.
    dataSource.query
      .mockResolvedValueOnce([{ cnt: usage.properties }])
      .mockResolvedValueOnce([{ cnt: usage.rooms }])
      .mockResolvedValueOnce([{ cnt: usage.staff }])
      .mockResolvedValueOnce([{ cnt: usage.channels }]);
  }

  beforeEach(async () => {
    subsRepo = { findOne: jest.fn() };
    dataSource = { query: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PlanLimitsService,
        { provide: getRepositoryToken(Subscription), useValue: subsRepo },
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();

    service = module.get(PlanLimitsService);
  });

  it('defaults to the trial (professional) limits when there is no subscription', async () => {
    subsRepo.findOne.mockResolvedValue(null);
    const plan = await service.getPlanForUser('user-1');
    expect(plan.limits).toEqual(PLANS.professional.limits);
  });

  it('allows creation when usage is below the plan limit', async () => {
    subsRepo.findOne.mockResolvedValue({ plan_code: 'starter' });
    withUsage({ properties: 0, rooms: 5, staff: 1, channels: 1 });
    const check = await service.canCreate('user-1', 'rooms');
    expect(check.limit).toBe(PLANS.starter.limits.rooms); // 10
    expect(check.usage).toBe(5);
    expect(check.allowed).toBe(true);
  });

  it('blocks creation when usage is at the plan limit', async () => {
    subsRepo.findOne.mockResolvedValue({ plan_code: 'starter' });
    withUsage({ properties: 1, rooms: 10, staff: 3, channels: 2 });
    const check = await service.canCreate('user-1', 'properties');
    expect(check.limit).toBe(1);
    expect(check.usage).toBe(1);
    expect(check.allowed).toBe(false);
  });

  it('resolves the owner user of a property', async () => {
    dataSource.query.mockResolvedValueOnce([{ user_id: 'owner-1' }]);
    const owner = await service.getOwnerUserId('prop-1');
    expect(owner).toBe('owner-1');
  });
});
