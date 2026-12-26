import { createE2eApp, describeWithDb } from './support/app';
import { INestApplication } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { DataSource } from 'typeorm';
import { BookingsCleanupService } from '../src/modules/bookings/bookings-cleanup.service';
import { bearer, http } from './support/http';
import { day, registerUser } from './support/tenant';

type Json = Record<string, any>;
type House = Awaited<ReturnType<typeof openHouse>>;

let app: INestApplication;
let db: DataSource;

const insert = (entity: string, values: Json) =>
  db.getRepository(entity).save({ ...values }) as Promise<Json>;

/** A published guest house with one bookable room type, an owner and a housekeeper. */
async function openHouse(rooms: number) {
  const slug = `enq-${randomBytes(5).toString('hex')}`;
  const owner = await registerUser(app, slug);
  const cleaner = await registerUser(app, slug);
  const property = await insert('Property', {
    name: `${slug} House`,
    slug,
    property_type: 'guesthouse',
    is_active: true,
    is_published: true,
    deposit_required: true,
    deposit_percentage: 50,
    cancellation_policy: 'Free cancellation up to 7 days before arrival',
  });
  await insert('PropertyUser', {
    property_id: property.id,
    user_id: owner.id,
    role: 'owner',
  });
  await insert('PropertyUser', {
    property_id: property.id,
    user_id: cleaner.id,
    role: 'housekeeping',
  });
  const type = await insert('RoomType', {
    property_id: property.id,
    name: 'Garden Room',
    base_price: 1000,
    max_occupancy: 2,
  });
  for (let i = 1; i <= rooms; i++) {
    await insert('Room', {
      property_id: property.id,
      room_type_id: type.id,
      name: `Garden ${i}`,
    });
  }
  await insert('PaymentSettings', {
    property_id: property.id,
    eft_enabled: true,
    eft_bank_name: 'FNB',
    eft_account_holder: 'Example Lodge',
    eft_account_number: '62000000000',
    eft_branch_code: '250655',
  });
  const id = property.id as string;
  return {
    id,
    slug,
    owner: owner.token,
    cleaner: cleaner.token,
    typeId: type.id as string,
  };
}

const staff = (house: House, token = house.owner) => {
  const base = `/api/properties/${house.id}`;
  return {
    get: (path: string) =>
      http(app)
        .get(base + path)
        .set(bearer(token)),
    post: (path: string, body: Json = {}) =>
      http(app)
        .post(base + path)
        .set(bearer(token))
        .send(body),
    patch: (path: string, body: Json = {}) =>
      http(app)
        .patch(base + path)
        .set(bearer(token))
        .send(body),
  };
};

const stay = (house: House, from = 30) => ({
  roomTypeId: house.typeId,
  checkIn: day(from),
  checkOut: day(from + 2),
  guestCount: 2,
});

const newEnquiry = async (house: House, extra: Json = {}) => {
  const res = await staff(house)
    .post('/enquiries', {
      guestName: 'Thandi Mokoena',
      phone: '082 123 4567',
      channel: 'whatsapp',
      ...extra,
    })
    .expect(201);
  return res.body.data as Json;
};

const sendQuote = async (house: House, extra: Json = {}) => {
  const enquiry = await newEnquiry(house);
  const res = await staff(house)
    .post(`/enquiries/${enquiry.id}/quotes`, { ...stay(house), ...extra })
    .expect(201);
  const detail = res.body.data as Json;
  return {
    enquiryId: enquiry.id as string,
    detail,
    token: detail.share.link.split('/').pop() as string,
  };
};

const accept = (token: string, extra: Json = {}) =>
  http(app)
    .post(`/api/public/quotes/${token}/accept`)
    .send({
      firstName: 'Thandi',
      lastName: 'Mokoena',
      email: `thandi-${token.slice(0, 8)}@example.com`,
      phone: '0821234567',
      acceptTerms: true,
      ...extra,
    });

const bookingRow = async (reference: string) =>
  (
    await db.query('SELECT * FROM bookings WHERE reference_number = $1', [
      reference,
    ])
  )[0] as Json;

const releaseHolds = () =>
  app.get(BookingsCleanupService).cancelExpiredPendingBookings();

const chooseEft = (session: string) =>
  http(app)
    .post('/api/public/payments/initiate')
    .set(bearer(session))
    .send({ paymentType: 'eft' });

async function eventually(check: () => Promise<void>) {
  for (let i = 0; ; i++) {
    try {
      return await check();
    } catch (err) {
      if (i >= 40) throw err;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
}

const enquiryStatus = async (house: House, id: string) =>
  (await staff(house).get(`/enquiries/${id}`).expect(200)).body.data
    .status as string;

/** An accepted quote whose guest chose EFT, whose hold has then run out. */
async function lapsedEftBooking(house: House) {
  const { enquiryId, token } = await sendQuote(house);
  const accepted = (await accept(token).expect(200)).body.data as Json;
  await chooseEft(accepted.guestSession.token).expect(201);
  const { id } = await bookingRow(accepted.referenceNumber);
  const eft = await staff(house)
    .post('/payments/eft', { bookingId: id, paymentType: 'deposit' })
    .expect(201);
  await db.query(
    `UPDATE bookings SET hold_expires_at = NOW() - interval '1 minute' WHERE id = $1`,
    [id],
  );
  await releaseHolds();
  return {
    enquiryId,
    token,
    bookingId: id as string,
    reference: accepted.referenceNumber as string,
    paymentId: eft.body.data.paymentId as string,
  };
}

describeWithDb('Enquiries, quotes and holds', () => {
  beforeAll(async () => {
    app = await createE2eApp();
    db = app.get(DataSource);
  }, 90_000);

  afterAll(async () => {
    await app?.close();
  });

  it('takes an enquiry through quote, deposit and confirmed booking', async () => {
    const house = await openHouse(1);
    const { enquiryId, detail, token } = await sendQuote(house, {
      total: 1800.5,
    });

    expect(detail).toMatchObject({ status: 'quoted', emailed: false });
    expect(detail.quotes[0]).toMatchObject({
      state: 'open',
      suggestedTotal: 2000,
      total: 1800.5,
      depositAmount: 900.25,
    });
    expect(detail.share.whatsapp.url).toMatch(
      /^https:\/\/wa\.me\/27821234567\?text=/,
    );
    expect(detail.share.whatsapp.message).toContain(detail.share.link);
    const [stored] = await db.query(
      'SELECT * FROM enquiry_quotes WHERE enquiry_id = $1',
      [enquiryId],
    );
    expect(JSON.stringify(stored)).not.toContain(token);

    await db.query('UPDATE room_types SET base_price = 9999 WHERE id = $1', [
      house.typeId,
    ]);
    const seen = (
      await http(app).get(`/api/public/quotes/${token}`).expect(200)
    ).body.data;
    expect(seen).toMatchObject({
      state: 'open',
      available: true,
      total: 1800.5,
      balanceAmount: 900.25,
    });
    expect(JSON.stringify(seen)).not.toContain('Thandi');

    const booked = (await accept(token).expect(200)).body.data;
    expect(booked).toMatchObject({
      status: 'pending',
      total: 1800.5,
      depositAmount: 900.25,
    });
    expect(await enquiryStatus(house, enquiryId)).toBe('accepted');

    const eft = (await chooseEft(booked.guestSession.token).expect(201)).body
      .data;
    expect(eft).toMatchObject({ status: 'pending', depositAmount: 900.25 });
    expect(eft.eftDetails.reference).toBe(booked.referenceNumber);

    const { id } = await bookingRow(booked.referenceNumber);
    await staff(house)
      .post('/payments/manual', {
        bookingId: id,
        amount: 900.25,
        paymentType: 'deposit',
        provider: 'eft',
      })
      .expect(201);
    await eventually(async () =>
      expect(await enquiryStatus(house, enquiryId)).toBe('booked'),
    );
    expect((await bookingRow(booked.referenceNumber)).status).toBe('confirmed');
  });

  it('makes one booking when accept is pressed several times at once', async () => {
    const house = await openHouse(3);
    const { token } = await sendQuote(house);
    const results = await Promise.all([
      accept(token),
      accept(token),
      accept(token),
      accept(token),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect(new Set(results.map((r) => r.body.data.referenceNumber)).size).toBe(
      1,
    );
    const rows = await db.query(
      'SELECT id FROM bookings WHERE property_id = $1',
      [house.id],
    );
    expect(rows).toHaveLength(1);
  });

  it('gives the last room to one of two quotes and tells the other plainly', async () => {
    const house = await openHouse(1);
    const [a, b] = [await sendQuote(house), await sendQuote(house)];
    const results = await Promise.all([accept(a.token), accept(b.token)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const refused = results.find((r) => r.status === 409)!;
    expect(refused.body.error.message).toMatch(/room has just been taken/);
    const loser = refused === results[0] ? a : b;
    expect(
      (await http(app).get(`/api/public/quotes/${loser.token}`)).body.data
        .available,
    ).toBe(false);
    expect(await enquiryStatus(house, loser.enquiryId)).toBe('quoted');
  });

  it('refuses expired, replaced and withdrawn quotes', async () => {
    const house = await openHouse(2);
    const expired = await sendQuote(house);
    await db.query(
      `UPDATE enquiry_quotes SET expires_at = NOW() WHERE enquiry_id = $1`,
      [expired.enquiryId],
    );
    expect(
      (await accept(expired.token).expect(410)).body.error.message,
    ).toMatch(/expired/);

    const older = await sendQuote(house);
    await staff(house)
      .post(`/enquiries/${older.enquiryId}/quotes`, stay(house))
      .expect(201);
    expect((await accept(older.token).expect(410)).body.error.message).toMatch(
      /newer quote/,
    );

    const lost = await sendQuote(house);
    await staff(house)
      .post(`/enquiries/${lost.enquiryId}/lost`, { reason: 'Too far' })
      .expect(200);
    await accept(lost.token).expect(410);
    await staff(house).post(`/enquiries/${lost.enquiryId}/reopen`).expect(200);
    await accept(lost.token).expect(200);
    await http(app)
      .get(`/api/public/quotes/${'0'.repeat(64)}`)
      .expect(404);
  });

  it('emails a link instead of a session when the email belongs to a known guest', async () => {
    const house = await openHouse(1);
    const { token } = await sendQuote(house);
    const email = `known-${house.slug}@example.com`;
    await insert('Guest', {
      property_id: house.id,
      first_name: 'Known',
      last_name: 'Guest',
      email,
      created_at: new Date(Date.now() - 86_400_000),
    });
    const res = (await accept(token, { email }).expect(200)).body.data;
    expect(res).toMatchObject({ guestSession: null, accessLinkEmailed: true });
    expect(JSON.stringify(res)).not.toContain('Known');
  });

  it('holds the room for the EFT period once, and never past the arrival day', async () => {
    const house = await openHouse(2);
    await staff(house)
      .patch('/payment-settings', { eftHoldHours: 169 })
      .expect(400);
    await staff(house)
      .patch('/payment-settings', { eftHoldHours: 24 })
      .expect(200);
    const booked = (await accept((await sendQuote(house)).token).expect(200))
      .body.data;
    const session = booked.guestSession.token as string;
    const minutes = (iso: string) => (Date.parse(iso) - Date.now()) / 60_000;
    expect(minutes(booked.holdExpiresAt)).toBeCloseTo(30, -1);

    const first = (await chooseEft(session).expect(201)).body.data
      .holdExpiresAt as string;
    expect(minutes(first)).toBeGreaterThan(24 * 60 - 2);
    expect(minutes(first)).toBeLessThan(24 * 60 + 2);
    expect((await chooseEft(session).expect(201)).body.data.holdExpiresAt).toBe(
      first,
    );

    await db.query(
      `UPDATE bookings SET booked_at = NOW() - interval '2 hours' WHERE property_id = $1`,
      [house.id],
    );
    await releaseHolds();
    expect((await bookingRow(booked.referenceNumber)).status).toBe('pending');

    await staff(house)
      .patch('/payment-settings', { eftHoldHours: 168 })
      .expect(200);
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Johannesburg',
    }).format();
    const tomorrow = new Date(Date.parse(today) + 86_400_000)
      .toISOString()
      .slice(0, 10);
    const soon = await sendQuote(house, { checkIn: today, checkOut: tomorrow });
    const soonBooking = (await accept(soon.token).expect(200)).body.data;
    const soonHold = (
      await chooseEft(soonBooking.guestSession.token).expect(201)
    ).body.data;
    expect(soonHold.holdExpiresAt).toBe(`${today}T22:00:00.000Z`);
  });

  it('releases a lapsed hold, reopens the enquiry and lets the guest accept again', async () => {
    const house = await openHouse(1);
    const lapsed = await lapsedEftBooking(house);
    const row = await bookingRow(lapsed.reference);
    expect(row.status).toBe('cancelled');
    expect(row.cancellation_reason).toMatch(
      /^Auto-cancelled: no payment received by \d+ \w+ \d{4}/,
    );
    await eventually(async () =>
      expect(await enquiryStatus(house, lapsed.enquiryId)).toBe('quoted'),
    );
    const again = (await accept(lapsed.token).expect(200)).body.data;
    expect(again.referenceNumber).not.toBe(lapsed.reference);
    expect(again.guestSession).not.toBeNull();
  });

  it('brings the booking back when a late EFT arrives and the room is free', async () => {
    const house = await openHouse(1);
    const lapsed = await lapsedEftBooking(house);
    await staff(house)
      .patch(`/payments/${lapsed.paymentId}/confirm-eft`)
      .expect(200);
    await eventually(async () => {
      expect((await bookingRow(lapsed.reference)).status).toBe('confirmed');
      expect(await enquiryStatus(house, lapsed.enquiryId)).toBe('booked');
    });
    const nights = await db.query(
      'SELECT status FROM room_availability WHERE booking_id = $1',
      [lapsed.bookingId],
    );
    expect(nights).toEqual([{ status: 'booked' }, { status: 'booked' }]);
  });

  it('says so when a late EFT arrives and the room has gone', async () => {
    const house = await openHouse(1);
    const lapsed = await lapsedEftBooking(house);
    await accept((await sendQuote(house)).token).expect(200);
    const res = await staff(house)
      .patch(`/payments/${lapsed.paymentId}/confirm-eft`)
      .expect(409);
    expect(res.body.error.message).toMatch(
      /Garden 1 is no longer available.*Refund the guest/,
    );
    const [payment] = await db.query(
      'SELECT status FROM payments WHERE id = $1',
      [lapsed.paymentId],
    );
    expect(payment.status).toBe('pending');
    expect((await bookingRow(lapsed.reference)).status).toBe('cancelled');
  });

  it('closes the quote when staff cancel the booking themselves', async () => {
    const house = await openHouse(1);
    const { enquiryId, token } = await sendQuote(house);
    const { referenceNumber } = (await accept(token).expect(200)).body.data;
    const { id } = await bookingRow(referenceNumber);
    await staff(house)
      .post(`/bookings/${id}/cancel`, { reason: 'Guest changed plans' })
      .expect(201);
    await eventually(async () =>
      expect(await enquiryStatus(house, enquiryId)).toBe('quoted'),
    );
    await accept(token).expect(410);
  });

  it('keeps enquiries inside their own property and away from housekeeping', async () => {
    const [mine, theirs] = [await openHouse(1), await openHouse(1)];
    const { enquiryId } = await sendQuote(theirs);
    const me = staff(mine);
    await me.get(`/enquiries/${enquiryId}`).expect(404);
    await me
      .patch(`/enquiries/${enquiryId}`, { guestName: 'Mine now' })
      .expect(404);
    await me.post(`/enquiries/${enquiryId}/quotes`, stay(mine)).expect(404);
    await me.post(`/enquiries/${enquiryId}/lost`).expect(404);
    await me.post(`/enquiries/${enquiryId}/reopen`).expect(404);
    await me.post('/enquiries/quote-preview', stay(theirs)).expect(404);
    const own = await newEnquiry(mine);
    await me
      .patch(`/enquiries/${own.id}`, { roomTypeId: theirs.typeId })
      .expect(400);
    await staff(theirs, mine.owner).get('/enquiries').expect(403);

    const cleaner = staff(mine, mine.cleaner);
    await cleaner.get('/enquiries').expect(403);
    await cleaner.get(`/enquiries/${own.id}`).expect(403);
    await cleaner
      .post('/enquiries', { guestName: 'X', channel: 'phone' })
      .expect(403);
    await cleaner.post(`/enquiries/${own.id}/quotes`, stay(mine)).expect(403);
  });

  it('lists, searches, counts and shows follow-ups that are due', async () => {
    const house = await openHouse(1);
    const due = await newEnquiry(house, {
      guestName: 'Due Today',
      followUpOn: day(-1),
    });
    await newEnquiry(house, { guestName: 'Next Week', followUpOn: day(7) });
    await sendQuote(house);
    const list = (query: string) =>
      staff(house).get(`/enquiries${query}`).expect(200);

    const all = (await list('?limit=2')).body;
    expect(all.data).toHaveLength(2);
    expect(all.data[0].latestQuote).toMatchObject({
      state: 'open',
      total: 2000,
    });
    expect(all.meta).toMatchObject({
      total: 3,
      totalPages: 2,
      followUpsDue: 1,
    });
    expect(all.meta.counts).toEqual({
      new: 2,
      quoted: 1,
      accepted: 0,
      booked: 0,
      lost: 0,
    });
    expect(
      (await list('?followUp=due')).body.data.map((e: Json) => e.id),
    ).toEqual([due.id]);
    expect((await list('?search=next%20w')).body.meta.total).toBe(1);
    expect((await list('?search=%25')).body.meta.total).toBe(0);

    const cleared = await staff(house)
      .patch(`/enquiries/${due.id}`, { followUpOn: null })
      .expect(200);
    expect(cleared.body.data).toMatchObject({
      followUpOn: null,
      guestName: 'Due Today',
    });
  });

  it('takes website enquiries for published properties only', async () => {
    const house = await openHouse(1);
    const send = (body: Json, slug = house.slug) =>
      http(app).post(`/api/public/properties/${slug}/enquiries`).send(body);
    const valid = {
      guestName: 'Sam',
      email: 'sam@example.com',
      checkIn: day(10),
      checkOut: day(12),
    };

    expect((await send(valid).expect(201)).body.data).toEqual({
      received: true,
    });
    expect(
      (await send({ ...valid, website: 'http://spam' }).expect(201)).body.data,
    ).toEqual({ received: true });
    await send({ guestName: 'Sam' }).expect(400);
    await send({ ...valid, checkOut: day(10) }).expect(400);
    await send({ ...valid, checkIn: '2027-02-30' }).expect(400);
    const { body } = await staff(house).get('/enquiries').expect(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0].channel).toBe('website');

    await db.query('UPDATE properties SET is_published = false WHERE id = $1', [
      house.id,
    ]);
    await send(valid).expect(404);
  });
});
