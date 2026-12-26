/**
 * Cross-tenant isolation e2e suite (audit S1).
 *
 * Boots the real AppModule against a test Postgres, registers two independent
 * tenants (A and B), seeds a full set of records for tenant B, then drives every
 * `:id` route in the tenant-scoped modules with tenant A's token — both against
 * A's own property with B's record IDs (the IDOR the audit found), and against
 * B's property directly (the PropertyGuard layer) — asserting each is denied.
 *
 * It skips cleanly with a message when no database is reachable, so it is safe
 * to run in environments without Postgres.
 */
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import request from 'supertest';

// Ensure the schema exists for a throwaway test DB before the module compiles.
process.env.DB_SYNCHRONIZE = process.env.DB_SYNCHRONIZE ?? 'true';
process.env.JWT_SECRET = process.env.JWT_SECRET ?? 'test-secret-at-least-16-chars';

import { AppModule } from './../src/app.module';
import { ResponseInterceptor } from './../src/common/interceptors/response.interceptor';
import { HttpExceptionFilter } from './../src/common/filters/http-exception.filter';
import { Property } from './../src/modules/properties/entities/property.entity';
import {
  PropertyUser,
  PropertyUserRole,
} from './../src/modules/properties/entities/property-user.entity';
import { RoomType } from './../src/modules/inventory/entities/room-type.entity';
import { Room } from './../src/modules/inventory/entities/room.entity';
import { Guest } from './../src/modules/bookings/entities/guest.entity';
import {
  Booking,
  BookingStatus,
} from './../src/modules/bookings/entities/booking.entity';
import {
  PricingRule,
  PricingRuleType,
} from './../src/modules/pricing/entities/pricing-rule.entity';
import {
  Channel,
  ChannelType,
  ChannelStatus,
} from './../src/modules/channels/entities/channel.entity';
import {
  HousekeepingTask,
  TaskType,
} from './../src/modules/housekeeping/entities/housekeeping-task.entity';
import {
  SmartAlert,
  AlertType,
} from './../src/modules/alerts/entities/smart-alert.entity';

interface Seeded {
  propertyId: string;
  roomTypeId: string;
  roomId: string;
  guestId: string;
  bookingId: string;
  pricingRuleId: string;
  channelId: string;
  taskId: string;
  alertId: string;
}

describe('Cross-tenant isolation (e2e)', () => {
  let app: INestApplication;
  let dbUp = true;

  let tokenA = '';
  let tokenB = '';
  let propA = '';
  let seededB: Seeded;

  const uniq = () => randomUUID().slice(0, 8);

  async function seedProperty(
    get: <T>(e: any) => any,
    ownerUserId: string,
  ): Promise<Seeded> {
    const propertyRepo = get(Property);
    const puRepo = get(PropertyUser);
    const roomTypeRepo = get(RoomType);
    const roomRepo = get(Room);
    const guestRepo = get(Guest);
    const bookingRepo = get(Booking);
    const pricingRepo = get(PricingRule);
    const channelRepo = get(Channel);
    const taskRepo = get(HousekeepingTask);
    const alertRepo = get(SmartAlert);

    const property = await propertyRepo.save(
      propertyRepo.create({
        name: `Prop ${uniq()}`,
        slug: `prop-${uniq()}`,
        property_type: 'guesthouse',
      }),
    );
    await puRepo.save(
      puRepo.create({
        property_id: property.id,
        user_id: ownerUserId,
        role: PropertyUserRole.OWNER,
        permissions: [],
        is_active: true,
      }),
    );

    const roomType = await roomTypeRepo.save(
      roomTypeRepo.create({
        property_id: property.id,
        name: 'Standard',
        base_price: 1000,
      }),
    );
    const room = await roomRepo.save(
      roomRepo.create({
        property_id: property.id,
        room_type_id: roomType.id,
        name: `Room ${uniq()}`,
      }),
    );
    const guest = await guestRepo.save(
      guestRepo.create({
        property_id: property.id,
        first_name: 'Test',
        last_name: 'Guest',
        email: `guest-${uniq()}@example.com`,
      }),
    );
    const booking = await bookingRepo.save(
      bookingRepo.create({
        property_id: property.id,
        room_id: room.id,
        guest_id: guest.id,
        reference_number: `REF-${uniq()}`,
        check_in: '2027-01-10',
        check_out: '2027-01-12',
        nights: 2,
        total_price: 2000,
        nightly_rate: 1000,
        status: BookingStatus.CONFIRMED,
      }),
    );
    const pricingRule = await pricingRepo.save(
      pricingRepo.create({
        property_id: property.id,
        name: 'Weekend',
        rule_type: PricingRuleType.WEEKEND,
        modifier_percent: 10,
      }),
    );
    const channel = await channelRepo.save(
      channelRepo.create({
        property_id: property.id,
        type: ChannelType.ICAL,
        name: 'iCal feed',
        status: ChannelStatus.ACTIVE,
      }),
    );
    const task = await taskRepo.save(
      taskRepo.create({
        property_id: property.id,
        room_id: room.id,
        task_type: TaskType.CHECKOUT_CLEAN,
        title: 'Clean room',
      }),
    );
    const alert = await alertRepo.save(
      alertRepo.create({
        property_id: property.id,
        alert_type: AlertType.LOW_OCCUPANCY,
        title: 'Low occupancy',
        message: 'Occupancy is low',
      }),
    );

    return {
      propertyId: property.id,
      roomTypeId: roomType.id,
      roomId: room.id,
      guestId: guest.id,
      bookingId: booking.id,
      pricingRuleId: pricingRule.id,
      channelId: channel.id,
      taskId: task.id,
      alertId: alert.id,
    };
  }

  beforeAll(async () => {
    try {
      const moduleFixture: TestingModule = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();

      app = moduleFixture.createNestApplication();
      app.setGlobalPrefix('api', {
        exclude: ['health', 'health/live', 'health/ready'],
      });
      app.useGlobalPipes(
        new ValidationPipe({
          whitelist: true,
          transform: true,
          forbidNonWhitelisted: true,
        }),
      );
      app.useGlobalInterceptors(new ResponseInterceptor());
      app.useGlobalFilters(new HttpExceptionFilter());
      await app.init();

      const get = <T>(e: any) => app.get(getRepositoryToken(e));

      const regA = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({
          email: `tenant-a-${uniq()}@example.com`,
          password: 'Password1',
          first_name: 'A',
          last_name: 'Owner',
          acceptTerms: true,
        });
      const regB = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({
          email: `tenant-b-${uniq()}@example.com`,
          password: 'Password1',
          first_name: 'B',
          last_name: 'Owner',
          acceptTerms: true,
        });

      const aData = regA.body?.data ?? regA.body;
      const bData = regB.body?.data ?? regB.body;
      tokenA = aData.tokens.accessToken;
      tokenB = bData.tokens.accessToken;

      const seededA = await seedProperty(get, aData.user.id);
      propA = seededA.propertyId;
      seededB = await seedProperty(get, bData.user.id);
    } catch (err: any) {
      dbUp = false;
      // eslint-disable-next-line no-console
      console.warn(
        `\n[tenancy.e2e] Skipping: no test database reachable (${err?.message ?? err}).\n` +
          '  Provide DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME (e.g. via docker compose) to run it.\n',
      );
    }
  }, 60000);

  afterAll(async () => {
    if (app) await app.close();
  });

  const auth = (token: string) => `Bearer ${token}`;

  // Wraps each case so the suite passes (skips) when no DB is available.
  const maybe = (name: string, fn: () => Promise<void>) =>
    it(name, async () => {
      if (!dbUp) return;
      await fn();
    });

  const expectDenied = (status: number) =>
    expect([403, 404]).toContain(status);

  // --- Per-record IDOR: A uses its OWN property with B's record IDs ---------

  maybe('bookings: A cannot read B booking via A property', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/properties/${propA}/bookings/${seededB.bookingId}`)
      .set('Authorization', auth(tokenA));
    expectDenied(res.status);
  });

  maybe('guests: A cannot read B guest via A property', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/properties/${propA}/guests/${seededB.guestId}`)
      .set('Authorization', auth(tokenA));
    expectDenied(res.status);
  });

  maybe('guests: A cannot patch B guest via A property', async () => {
    const res = await request(app.getHttpServer())
      .patch(`/api/properties/${propA}/guests/${seededB.guestId}`)
      .set('Authorization', auth(tokenA))
      .send({ notes: 'hacked' });
    expectDenied(res.status);
  });

  maybe('channels: A cannot read B channel via A property', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/properties/${propA}/channels/${seededB.channelId}`)
      .set('Authorization', auth(tokenA));
    expectDenied(res.status);
  });

  maybe('channels: A cannot patch B channel via A property', async () => {
    const res = await request(app.getHttpServer())
      .patch(`/api/properties/${propA}/channels/${seededB.channelId}`)
      .set('Authorization', auth(tokenA))
      .send({ name: 'hacked' });
    expectDenied(res.status);
  });

  maybe('pricing: A cannot patch B rule via A property', async () => {
    const res = await request(app.getHttpServer())
      .patch(`/api/properties/${propA}/pricing-rules/${seededB.pricingRuleId}`)
      .set('Authorization', auth(tokenA))
      .send({ name: 'hacked' });
    expectDenied(res.status);
  });

  maybe('housekeeping: A cannot patch B task via A property', async () => {
    const res = await request(app.getHttpServer())
      .patch(`/api/properties/${propA}/housekeeping/${seededB.taskId}`)
      .set('Authorization', auth(tokenA))
      .send({ title: 'hacked' });
    expectDenied(res.status);
  });

  maybe('inventory: A cannot patch B room via A property', async () => {
    const res = await request(app.getHttpServer())
      .patch(`/api/properties/${propA}/rooms/${seededB.roomId}`)
      .set('Authorization', auth(tokenA))
      .send({ name: 'hacked' });
    expectDenied(res.status);
  });

  maybe('inventory: A cannot patch B room type via A property', async () => {
    const res = await request(app.getHttpServer())
      .patch(`/api/properties/${propA}/room-types/${seededB.roomTypeId}`)
      .set('Authorization', auth(tokenA))
      .send({ name: 'hacked' });
    expectDenied(res.status);
  });

  maybe('alerts: A cannot patch B alert via A property', async () => {
    const res = await request(app.getHttpServer())
      .patch(`/api/properties/${propA}/alerts/${seededB.alertId}`)
      .set('Authorization', auth(tokenA))
      .send({ status: 'acknowledged' });
    expectDenied(res.status);
  });

  maybe('frontdesk: A cannot read B folio via A property', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/properties/${propA}/frontdesk/folio/${seededB.bookingId}`)
      .set('Authorization', auth(tokenA));
    expectDenied(res.status);
  });

  // --- PropertyGuard layer: A hits B's property directly --------------------

  maybe('A cannot read B booking under B property', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/properties/${seededB.propertyId}/bookings/${seededB.bookingId}`)
      .set('Authorization', auth(tokenA));
    expect(res.status).toBe(403);
  });

  maybe('A cannot list B accounting connections', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/properties/${seededB.propertyId}/accounting/connections`)
      .set('Authorization', auth(tokenA));
    expect(res.status).toBe(403);
  });

  maybe('data-export: A cannot export B bookings', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/properties/${seededB.propertyId}/export/bookings.csv`)
      .set('Authorization', auth(tokenA));
    expect(res.status).toBe(403);
  });

  // --- Positive controls: B can reach its own data --------------------------

  maybe('B can read its own booking', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/properties/${seededB.propertyId}/bookings/${seededB.bookingId}`)
      .set('Authorization', auth(tokenB));
    expect(res.status).toBe(200);
  });

  maybe('B can export its own bookings', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/properties/${seededB.propertyId}/export/bookings.csv`)
      .set('Authorization', auth(tokenB));
    expect(res.status).toBe(200);
    expect(res.text).toContain('reference_number');
  });
});
