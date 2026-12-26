import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import type { Tenant } from '../support/tenant';
import { expectNoTraceOf, errorOf, RequestInput, send, World } from './world';

const API = '/api/public';

/** Every guest-portal action, in an order that leaves the booking usable for the next one. */
const GUEST_ACTIONS: Record<string, (t: Tenant) => RequestInput> = {
  [`GET ${API}/bookings/details`]: () => ({}),
  [`GET ${API}/payments/methods`]: () => ({}),
  [`POST ${API}/data/export`]: () => ({}),
  [`POST ${API}/consent/grant`]: () => ({
    body: { consentTypes: ['marketing_whatsapp'] },
  }),
  [`POST ${API}/consent/withdraw`]: () => ({
    body: { consentTypes: ['marketing_whatsapp'] },
  }),
  [`POST ${API}/bookings/packages`]: (t) => ({
    body: { packageId: t.ids.package, quantity: 1 },
  }),
  [`POST ${API}/payments/initiate`]: () => ({ body: { paymentType: 'eft' } }),
  [`PATCH ${API}/bookings/modify`]: () => ({
    body: { specialRequests: 'Late arrival' },
  }),
  [`POST ${API}/bookings/check-in`]: () => ({
    body: { expectedArrivalTime: '15:00' },
  }),
  [`POST ${API}/bookings/cancel`]: () => ({
    body: { reason: 'plans changed' },
  }),
};

/** Refused while the guest still has active bookings, which is as far as this needs to go. */
const ERASURE = `POST ${API}/data/erasure`;

export function guestSessionSuite(getWorld: () => World): void {
  const otherGuestRows = async ({ app, a }: World) => {
    const rows = app.get(DataSource);
    return {
      guest: await rows
        .getRepository('Guest')
        .findOneBy({ id: a.ids.otherGuest }),
      booking: await rows
        .getRepository('Booking')
        .findOneBy({ id: a.ids.otherBooking }),
    };
  };

  it('every guest-session route is exercised here', () => {
    const guarded = getWorld()
      .routes.filter((r) => r.guards.includes('GuestSessionGuard'))
      .map((r) => r.key);
    expect(guarded).toEqual(
      [...Object.keys(GUEST_ACTIONS), ERASURE].sort((x, y) =>
        x.localeCompare(y),
      ),
    );
  });

  it.each([...Object.keys(GUEST_ACTIONS), ERASURE])(
    '%s needs a real guest session',
    async (key) => {
      const world = getWorld();
      const { a, b } = world;
      const jwt = new JwtService({});
      const claims = jwt.decode<Record<string, unknown>>(
        a.guestSession('stay'),
      );
      const rest = { ...claims };
      for (const claim of ['aud', 'exp', 'iat']) delete rest[claim];
      const secret = process.env.GUEST_JWT_SECRET ?? process.env.JWT_SECRET;
      const before = [
        await world.snapshot(a.propertyId),
        await world.snapshot(b.propertyId),
      ];

      const tokens = {
        none: undefined,
        staff: a.users.owner.token,
        'signed with another key': jwt.sign(rest, {
          secret: 'not-the-secret',
          audience: 'guest',
        }),
        'without the guest audience': jwt.sign(rest, { secret }),
      };
      for (const [kind, token] of Object.entries(tokens)) {
        const res = await send(world, key, {
          ...GUEST_ACTIONS[key]?.(a),
          token,
        });
        expect({ kind, status: res.status }).toEqual({ kind, status: 401 });
      }
      expect([
        await world.snapshot(a.propertyId),
        await world.snapshot(b.propertyId),
      ]).toEqual(before);
    },
  );

  it('a guest token opens no staff route', async () => {
    const world = getWorld();
    const token = world.a.guestSession('stay');
    for (const key of [
      'GET /api/auth/me',
      'GET /api/properties',
      'GET /api/billing/subscription',
    ]) {
      expect((await send(world, key, { token })).status).toBe(401);
    }
    const own = { token, propertyId: world.a.propertyId };
    expect(
      (await send(world, 'GET /api/properties/:propertyId', own)).status,
    ).toBe(401);
  });

  it("refuses to add another customer's package to the guest's booking", async () => {
    const world = getWorld();
    const { a, b } = world;
    const key = `POST ${API}/bookings/packages`;
    const body = { packageId: b.ids.package, quantity: 1 };
    const res = await send(world, key, { token: a.guestSession('stay'), body });
    expect([res.status, errorOf(res)]).toEqual([404, 'Package not found']);
  });

  it('refuses erasure while the guest has active bookings', async () => {
    const world = getWorld();
    const before = await world.snapshot(world.b.propertyId);
    const res = await send(world, ERASURE, {
      token: world.a.guestSession('stay'),
    });
    expect([res.status, errorOf(res)]).toEqual([
      400,
      expect.stringContaining('while active bookings exist'),
    ]);
    expect(await world.snapshot(world.b.propertyId)).toEqual(before);
  });

  it.each(Object.keys(GUEST_ACTIONS))(
    '%s touches only the booking in the session',
    async (key) => {
      const world = getWorld();
      const { a, b } = world;
      const othersBefore = await otherGuestRows(world);
      const tenantBefore = await world.snapshot(b.propertyId);

      const input = { ...GUEST_ACTIONS[key](a), token: a.guestSession('stay') };
      const res = await send(world, key, input);
      expect(res.status < 300 ? '' : res.text).toBe('');
      expectNoTraceOf(b, res);
      for (const id of [
        'otherGuest',
        'otherGuestEmail',
        'otherBooking',
        'otherBookingRef',
      ]) {
        expect(res.text).not.toContain(a.ids[id]);
      }
      // A data export must include everything held about the guest, notes on them included.
      const secret = key.endsWith('/data/export')
        ? 'staff-only booking note'
        : 'staff-only';
      expect(res.text).not.toContain(secret);

      expect(await otherGuestRows(world)).toEqual(othersBefore);
      expect(await world.snapshot(b.propertyId)).toEqual(tenantBefore);
    },
  );
}
