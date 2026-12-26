import { randomUUID } from 'crypto';
import type { Response } from 'supertest';
import { DataSource } from 'typeorm';
import { day } from '../support/tenant';
import { errorOf, expectNoTraceOf, RequestInput, send, World } from './world';

const API = '/api/public';
const stay = (from: number) => ({
  checkIn: day(from),
  checkOut: day(from + 2),
});
const newcomer = {
  firstName: 'New',
  lastName: 'Comer',
  email: 'newcomer@example.com',
};

/** Text that is seeded only into staff-side fields. */
const STAFF_ONLY = /staff-only|wifi-secret|-merchant|-id-(guest|otherGuest)/;

export function publicRouteSuite(getWorld: () => World): void {
  const answer = (res: Response) => [res.status, errorOf(res)];

  /** Runs a request that must leave B untouched and give nothing of B away. */
  async function sendAgainstB(
    key: string,
    input: RequestInput,
  ): Promise<Response> {
    const world = getWorld();
    const before = await world.snapshot(world.b.propertyId);
    const res = await send(world, key, input);
    expectNoTraceOf(world.b, res, input);
    expect(await world.snapshot(world.b.propertyId)).toEqual(before);
    return res;
  }

  it.each([
    '',
    '/availability',
    '/guestbook',
    '/packages',
    '/rate-plans',
    '/reviews',
  ])(
    'the public page of one property (%s) shows nothing private or foreign',
    async (path) => {
      const { a } = getWorld();
      const query = path === '/availability' ? stay(150) : undefined;
      const key = `GET ${API}/properties/:slug${path}`;
      const res = await sendAgainstB(key, { params: { slug: a.slug }, query });
      expect(res.status).toBe(200);
      expect(res.text).not.toMatch(STAFF_ONLY);
      expect(res.text).not.toContain(a.ids.guestEmail);
    },
  );

  it('gives the wifi password only to a guest of that property', async () => {
    const world = getWorld();
    const { a, b } = world;
    const key = `GET ${API}/properties/:slug/guestbook`;
    const token = a.guestSession('stay');
    const own = await send(world, key, { params: { slug: a.slug }, token });
    expect(own.text).toContain(`${a.marker}-wifi-secret`);
    const foreign = await send(world, key, { params: { slug: b.slug }, token });
    expect(foreign.status).toBe(200);
    expect(foreign.text).not.toContain('wifi-secret');
  });

  it("books only the named property's rooms, rate plans and packages", async () => {
    const { a, b } = getWorld();
    const key = `POST ${API}/bookings`;
    const base = { propertySlug: a.slug, guest: newcomer, ...stay(150) };
    const attempts: [(id: string) => object, id: string, status: number][] = [
      [(roomId) => ({ roomId }), b.ids.room, 404],
      [(roomTypeId) => ({ roomTypeId }), b.ids.roomType, 404],
      [(roomTypeId) => ({ rooms: [{ roomTypeId }] }), b.ids.roomType, 404],
      [
        (ratePlanId) => ({ roomId: a.ids.room, ratePlanId }),
        b.ids.ratePlan,
        400,
      ],
      [
        (packageId) => ({
          roomId: a.ids.room,
          packages: [{ packageId, quantity: 1 }],
        }),
        b.ids.package,
        400,
      ],
      [
        (promoCode) => ({ roomId: a.ids.room, promoCode }),
        b.ids.promoCode,
        400,
      ],
    ];
    for (const [fields, foreignId, status] of attempts) {
      const tryId = async (id: string) => {
        const res = await sendAgainstB(key, {
          body: { ...base, ...fields(id) },
        });
        return [res.status, errorOf(res).replaceAll(id, '<id>')];
      };
      const foreign = await tryId(foreignId);
      expect(foreign[0]).toBe(status);
      expect(foreign).toEqual(
        await tryId(
          status === 400 && foreignId === b.ids.promoCode
            ? 'NOSUCHCODE'
            : randomUUID(),
        ),
      );
    }

    const valid = {
      roomTypeId: a.ids.roomType,
      ratePlanId: a.ids.ratePlan,
      packages: [{ packageId: a.ids.package, quantity: 1 }],
      promoCode: a.ids.promoCode,
    };
    expect(
      (await sendAgainstB(key, { body: { ...base, ...valid } })).status,
    ).toBe(201);
  });

  it('returns nothing stored about the owner of an email address someone else typed', async () => {
    const { a } = getWorld();
    const guest = {
      firstName: 'Some',
      lastName: 'Stranger',
      email: a.ids.otherGuestEmail,
    };
    const key = `POST ${API}/bookings`;
    const single = { roomId: a.ids.room, ...stay(160) };
    const group = {
      rooms: [{ roomTypeId: a.ids.roomType }, { roomTypeId: a.ids.roomType }],
      ...stay(170),
    };
    for (const choice of [single, group]) {
      const res = await sendAgainstB(key, {
        body: { propertySlug: a.slug, guest, ...choice },
      });
      expect(res.status).toBe(201);
      expect(res.text).not.toMatch(STAFF_ONLY);
      expect(res.text).not.toMatch(
        /\+2782|total_stays|total_revenue|id_number|internal_notes/,
      );
    }
  });

  it('keeps a guest shared by two customers as two separate records', async () => {
    const { app, a, b } = getWorld();
    const guest = {
      firstName: 'Shared',
      lastName: 'Guest',
      email: b.ids.guestEmail,
    };
    const body = {
      propertySlug: a.slug,
      roomId: a.ids.room,
      guest,
      ...stay(180),
    };
    expect((await sendAgainstB(`POST ${API}/bookings`, { body })).status).toBe(
      201,
    );
    const records = await app
      .get(DataSource)
      .getRepository('Guest')
      .findBy({ email: b.ids.guestEmail });
    expect(records.map((g) => g.property_id as string).sort()).toEqual(
      [a.propertyId, b.propertyId].sort(),
    );
  });

  it('does not reveal whether a reference, email, code or token exists elsewhere', async () => {
    const world = getWorld();
    const { a, b } = world;
    const email = a.ids.guestEmail;
    const ref = b.ids.bookingRef;
    const unknownRef = 'ZZZZ-0000';
    const rating = { overallRating: 1 };
    const pairs: [
      key: string,
      status: number,
      foreign: RequestInput,
      unknown: RequestInput,
    ][] = [
      [
        `POST ${API}/bookings/lookup`,
        201,
        { body: { referenceNumber: ref, email } },
        { body: { referenceNumber: unknownRef, email } },
      ],
      [
        `POST ${API}/reviews`,
        404,
        { body: { referenceNumber: b.ids.pastBookingRef, email, ...rating } },
        { body: { referenceNumber: unknownRef, email, ...rating } },
      ],
      [
        `POST ${API}/data/erasure/cancel`,
        201,
        { body: { referenceNumber: ref, email } },
        { body: { referenceNumber: unknownRef, email } },
      ],
      [
        `POST ${API}/promo-codes/validate`,
        201,
        { body: { propertySlug: a.slug, code: b.ids.promoCode } },
        { body: { propertySlug: a.slug, code: 'NOSUCHCODE' } },
      ],
      [
        `POST ${API}/bookings/track-progress`,
        400,
        {
          body: {
            propertySlug: a.slug,
            email,
            stepReached: 1,
            roomTypeId: b.ids.roomType,
          },
        },
        {
          body: {
            propertySlug: a.slug,
            email,
            stepReached: 1,
            roomTypeId: randomUUID(),
          },
        },
      ],
      [
        'GET /api/invoices/by-number/:invoiceNumber',
        404,
        {
          params: { invoiceNumber: b.ids.invoiceNumber },
          query: { propertySlug: a.slug, email },
        },
        {
          params: { invoiceNumber: 'INV-0000' },
          query: { propertySlug: a.slug, email },
        },
      ],
      [
        `GET ${API}/ical/:token/:roomTypeId`,
        404,
        { params: { token: a.ids.icalToken, roomTypeId: b.ids.roomType } },
        { params: { token: a.ids.icalToken, roomTypeId: randomUUID() } },
      ],
    ];
    for (const [key, status, foreign, unknown] of pairs) {
      const res = await sendAgainstB(key, foreign);
      expect([key, res.status]).toEqual([key, status]);
      expect(answer(res)).toEqual(answer(await send(world, key, unknown)));
    }
  });

  it('the same lookups work for the real owner of the record', async () => {
    const world = getWorld();
    const { a } = world;
    const email = a.ids.otherGuestEmail;
    const own: [key: string, input: RequestInput][] = [
      [
        `POST ${API}/bookings/lookup`,
        { body: { referenceNumber: a.ids.otherBookingRef, email } },
      ],
      [
        `POST ${API}/promo-codes/validate`,
        { body: { propertySlug: a.slug, code: a.ids.promoCode } },
      ],
      [
        `POST ${API}/bookings/track-progress`,
        {
          body: {
            propertySlug: a.slug,
            email,
            stepReached: 1,
            roomTypeId: a.ids.roomType,
          },
        },
      ],
      [
        'GET /api/invoices/by-number/:invoiceNumber',
        {
          params: { invoiceNumber: a.ids.invoiceNumber },
          query: { propertySlug: a.slug, email: a.ids.guestEmail },
        },
      ],
      [
        `GET ${API}/ical/:token/:roomTypeId`,
        { params: { token: a.ids.icalToken, roomTypeId: a.ids.roomType } },
      ],
    ];
    for (const [key, input] of own) {
      const res = await sendAgainstB(key, input);
      expect({
        key,
        ok: res.status < 300,
        text: res.status < 300 ? '' : res.text,
      }).toEqual({
        key,
        ok: true,
        text: '',
      });
      expect(res.text).not.toMatch(STAFF_ONLY);
    }
  });

  it('emails an access link only when reference and email belong together', async () => {
    const world = getWorld();
    const { app, a, b } = world;
    const links = app.get(DataSource).getRepository('GuestAccessToken');
    const key = `POST ${API}/bookings/access-link`;
    const ask = (referenceNumber: string, email: string) =>
      sendAgainstB(key, { body: { referenceNumber, email } });

    const mismatched = await ask(b.ids.bookingRef, a.ids.guestEmail);
    expect(await links.countBy({ property_id: b.propertyId })).toBe(0);
    const matched = await ask(a.ids.otherBookingRef, a.ids.otherGuestEmail);
    expect(await links.countBy({ booking_id: a.ids.otherBooking })).toBe(1);
    expect(answer(matched)).toEqual(answer(mismatched));
  });

  it('rejects made-up one-time tokens', async () => {
    const token = randomUUID().replaceAll('-', '').repeat(2);
    const redeem = await sendAgainstB(
      `POST ${API}/bookings/access-link/redeem`,
      { body: { token } },
    );
    expect(redeem.status).toBe(401);
    const confirm = await sendAgainstB(`POST ${API}/data/erasure/confirm`, {
      body: { token },
    });
    expect(confirm.status).toBe(404);
  });

  it('takes an enquiry for the named property only, with its own room types', async () => {
    const { a, b } = getWorld();
    const key = `POST ${API}/properties/:slug/enquiries`;
    const ask = (roomTypeId: string) =>
      sendAgainstB(key, {
        params: { slug: a.slug },
        body: { guestName: 'Visitor', email: newcomer.email, roomTypeId },
      });
    const foreign = await ask(b.ids.roomType);
    expect(foreign.status).toBe(400);
    expect(answer(foreign)).toEqual(answer(await ask(randomUUID())));
    expect((await ask(a.ids.roomType)).status).toBe(201);
  });

  it('opens a quote only with its own link', async () => {
    const world = getWorld();
    const { a } = world;
    const sent = await send(
      world,
      'POST /api/properties/:propertyId/enquiries/:enquiryId/quotes',
      {
        propertyId: a.propertyId,
        params: { enquiryId: a.ids.newEnquiry },
        token: a.users.owner.token,
        body: {
          roomTypeId: a.ids.roomType,
          ...stay(190),
          guestCount: 1,
          sendEmail: false,
        },
      },
    );
    expect(sent.status).toBe(201);
    const token = /\/quote\/([\w-]{20,})/.exec(sent.text)?.[1] ?? '';
    const accept = {
      firstName: 'New',
      lastName: 'Comer',
      email: newcomer.email,
      acceptTerms: true,
    };
    const view = `GET ${API}/quotes/:token`;
    const agree = `POST ${API}/quotes/:token/accept`;

    const madeUp = { params: { token: token.split('').reverse().join('') } };
    expect((await sendAgainstB(view, madeUp)).status).toBe(404);
    expect(
      (await sendAgainstB(agree, { ...madeUp, body: accept })).status,
    ).toBe(404);

    const real = { params: { token } };
    for (const res of [
      await sendAgainstB(view, real),
      await sendAgainstB(agree, { ...real, body: accept }),
    ]) {
      expect(res.status).toBe(200);
      expect(res.text).not.toMatch(STAFF_ONLY);
      expect(res.text).not.toContain('would like a quiet room');
    }
  });

  it('ignores provider callbacks it cannot authenticate', async () => {
    const world = getWorld();
    const { b } = world;
    const itn = {
      m_payment_id: b.ids.pendingEft,
      payment_status: 'COMPLETE',
      amount_gross: '1.00',
    };
    await sendAgainstB('POST /api/payments/payfast/itn', { body: itn });
    const billing = {
      m_payment_id: b.users.owner.id,
      payment_status: 'CANCELLED',
      token: 'x',
    };
    await sendAgainstB('POST /api/billing/payfast/itn', { body: billing });
    const revision = { property_id: b.propertyId };
    const channex = await sendAgainstB('POST /api/channels/channex/webhook', {
      body: revision,
    });
    expect(channex.status).toBe(403);
    const whatsapp = await sendAgainstB('POST /api/webhooks/whatsapp', {
      body: { entry: [] },
    });
    expect(whatsapp.status).toBeGreaterThanOrEqual(400);
  });
}
