import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import axios from 'axios';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { payfastEncode } from '../src/modules/payments/utils/payfast.util';
import { createE2eApp, describeWithDb } from './support/app';
import { bearer, http } from './support/http';
import { day, registerUser } from './support/tenant';

type Json = Record<string, any>;
type House = Awaited<ReturnType<typeof openHouse>>;

const PASSPHRASE = 'e2e passphrase';
const PAYFAST = {
  payfast_enabled: true,
  payfast_sandbox: true,
  payfast_merchant_id: '10000001',
  payfast_merchant_key: 'e2ekey',
  payfast_passphrase: PASSPHRASE,
};

let app: INestApplication;
let db: DataSource;
let validate: jest.SpyInstance;

const insert = (entity: string, values: Json) => db.getRepository(entity).save({ ...values }) as Promise<Json>;
const rows = (entity: string, where: Json) => db.getRepository(entity).findBy(where) as Promise<Json[]>;
const settle = (ms = 500) => new Promise((resolve) => setTimeout(resolve, ms));

/** Confirmations and alerts follow a payment in the background. */
async function until(check: () => Promise<boolean>) {
  for (let i = 0; i < 40 && !(await check()); i++) await settle(250);
}

async function openHouse(paymentSettings: Json) {
  const slug = `pay-${randomBytes(5).toString('hex')}`;
  const owner = await registerUser(app, slug);
  const property = await insert('Property', {
    name: `${slug} House`, slug, property_type: 'guesthouse', email: `${slug}@example.com`,
    is_active: true, is_published: true, deposit_required: true, deposit_percentage: 50,
  });
  await insert('PropertyUser', { property_id: property.id, user_id: owner.id, role: 'owner' });
  const type = await insert('RoomType', { property_id: property.id, name: 'Garden', base_price: 1000, max_occupancy: 2 });
  for (const name of ['G1', 'G2']) await insert('Room', { property_id: property.id, room_type_id: type.id, name });
  await insert('PaymentSettings', { property_id: property.id, ...paymentSettings });
  return { slug, id: property.id as string, typeId: type.id as string, auth: bearer(owner.token) };
}

let nextDay = 20;
async function bookOnline(house: House, roomCount = 1) {
  const from = (nextDay += 2);
  const email = `guest-${randomBytes(4).toString('hex')}@example.com`;
  const res = await http(app).post('/api/public/bookings').send({
    propertySlug: house.slug,
    ...(roomCount > 1
      ? { rooms: Array.from({ length: roomCount }, () => ({ roomTypeId: house.typeId, guestCount: 1 })) }
      : { roomTypeId: house.typeId }),
    checkIn: day(from), checkOut: day(from + 1), guestCount: 1,
    guest: { firstName: "Siya's", lastName: 'Guest (é)', email },
    consent: true,
  });
  expect([res.status, res.body.error]).toEqual([201, undefined]);
  const reference = (roomCount > 1 ? res.body.data.bookings[0] : res.body.data).reference_number;
  const [booking] = await rows('Booking', { reference_number: reference });
  return { ...booking, email, response: res.body.data } as Json;
}

const guestAuth = (booking: Json) =>
  bearer(
    new JwtService({}).sign(
      { scope: 'guest', bookingId: booking.id, propertyId: booking.property_id, referenceNumber: booking.reference_number, email: booking.email },
      { secret: process.env.GUEST_JWT_SECRET ?? process.env.JWT_SECRET, audience: 'guest' },
    ),
  );

/** What PayFast would post for the payment page the guest was sent to. */
async function startDeposit(booking: Json) {
  const res = await http(app).post('/api/public/payments/initiate').set(guestAuth(booking)).send({ paymentType: 'deposit' });
  expect([res.status, res.body.error]).toEqual([201, undefined]);
  const page = new URL(res.body.data.redirectUrl).searchParams;
  return {
    m_payment_id: page.get('m_payment_id')!, pf_payment_id: randomBytes(4).toString('hex'),
    payment_status: 'COMPLETE', item_name: page.get('item_name')!, item_description: '',
    amount_gross: page.get('amount')!, amount_fee: '-5.00', amount_net: '1.00',
    name_first: "Siya's", name_last: 'Guest (é)', merchant_id: PAYFAST.payfast_merchant_id,
  } as Record<string, string>;
}

function notify(fields: Record<string, string>) {
  const query = Object.entries(fields).map(([k, v]) => `${k}=${payfastEncode(v)}`).join('&');
  const signature = createHash('md5').update(`${query}&passphrase=${payfastEncode(PASSPHRASE)}`).digest('hex');
  return http(app).post('/api/payments/payfast/itn').type('form').send(`${query}&signature=${signature}`);
}

describeWithDb('Payments', () => {
  let house: House;

  beforeAll(async () => {
    app = await createE2eApp();
    db = app.get(DataSource);
    house = await openHouse(PAYFAST);
    validate = jest.spyOn(axios, 'post').mockResolvedValue({ status: 200, data: 'VALID' });
  });
  afterEach(() => validate.mockReset().mockResolvedValue({ status: 200, data: 'VALID' }));
  afterAll(() => app?.close());

  it('confirms the booking once when PayFast reports the deposit, however often it does', async () => {
    const booking = await bookOnline(house);
    const itn = await startDeposit(booking);
    expect(itn.amount_gross).toBe('500.00');
    const statuses = (await Promise.all([notify(itn), notify(itn), notify(itn)])).map((r) => r.status);
    expect(statuses.every((s) => s < 300)).toBe(true);
    await until(async () => (await rows('Booking', { id: booking.id, status: 'confirmed' })).length === 1);
    expect((await rows('Booking', { id: booking.id }))[0].status).toBe('confirmed');
    const paid = await rows('Payment', { booking_id: booking.id, status: 'completed' });
    expect(paid.map((p) => Number(p.amount))).toEqual([500]);
  });

  it('splits one deposit over the rooms of a group and confirms them all', async () => {
    const booking = await bookOnline(house, 2);
    const itn = await startDeposit(booking);
    expect(itn.amount_gross).toBe('1000.00');
    await notify(itn);
    await until(async () => (await rows('Booking', { group_id: booking.group_id, status: 'pending' })).length === 0);
    const group = await rows('Booking', { group_id: booking.group_id });
    expect(group.map((b) => b.status)).toEqual(['confirmed', 'confirmed']);
    for (const room of group) {
      const paid = await rows('Payment', { booking_id: room.id, status: 'completed' });
      expect(paid.map((p) => Number(p.amount))).toEqual([500]);
    }
  });

  it('asks PayFast to try again when it cannot be reached to check a notification', async () => {
    const booking = await bookOnline(house);
    const itn = await startDeposit(booking);
    validate.mockRejectedValue(new Error('ECONNRESET'));
    expect((await notify(itn)).status).toBe(503);
    expect(await rows('Payment', { booking_id: booking.id, status: 'completed' })).toEqual([]);
    validate.mockResolvedValue({ status: 200, data: 'VALID' });
    await notify(itn);
    expect(await rows('Payment', { booking_id: booking.id, status: 'completed' })).toHaveLength(1);
  });

  it('records nothing for a forged notification', async () => {
    const booking = await bookOnline(house);
    const itn = await startDeposit(booking);
    const forged = new URLSearchParams({ ...itn, signature: 'f'.repeat(32) }).toString();
    await http(app).post('/api/payments/payfast/itn').type('form').send(forged);
    validate.mockResolvedValue({ status: 200, data: 'INVALID' });
    await notify(itn);
    expect(await rows('Payment', { booking_id: booking.id, status: 'completed' })).toEqual([]);
  });

  it('tells the owner when PayFast took a different amount', async () => {
    const booking = await bookOnline(house);
    const itn = await startDeposit(booking);
    await notify({ ...itn, amount_gross: '5.00' });
    await settle();
    expect(await rows('Payment', { booking_id: booking.id, status: 'completed' })).toEqual([]);
    const alerts = await rows('SmartAlert', { property_id: house.id, alert_type: 'payment_problem' });
    expect(alerts.filter((a) => a.metadata.bookingId === booking.id)).toHaveLength(1);
  });

  it('never refunds more than was paid, even when asked twice at once', async () => {
    const booking = await bookOnline(house);
    await notify(await startDeposit(booking));
    const [payment] = await rows('Payment', { booking_id: booking.id, status: 'completed' });
    const url = `/api/properties/${house.id}/refunds`;
    const ask = () =>
      http(app).post(url).set(house.auth).send({ bookingId: booking.id, originalPaymentId: payment.id, amount: 400, reason: 'guest_cancellation' });
    const asked = await Promise.all([ask(), ask(), ask()]);
    expect(asked.map((r) => r.status).sort()).toEqual([201, 400, 400]);
    const id = asked.find((r) => r.status === 201)!.body.data.id;

    expect((await http(app).patch(`${url}/${id}/approve`).set(house.auth).send({})).status).toBe(200);
    validate.mockResolvedValue({ status: 200, data: { code: 200, status: 'success', data: { response: true } } });
    const paid = await Promise.all([1, 2, 3].map(() => http(app).patch(`${url}/${id}/process`).set(house.auth).send({})));
    expect(paid.filter((r) => r.status === 200)).toHaveLength(1);
    expect(validate.mock.calls.filter(([target]) => /refunds/.test(String(target)))).toHaveLength(1);
    expect(await rows('Payment', { booking_id: booking.id, payment_type: 'refund' })).toHaveLength(1);
  });

  it('holds the room and warns the owner when a deposit cannot be paid online', async () => {
    const bare = await openHouse({ eft_hold_hours: 48 });
    const booking = await bookOnline(bare);
    const hours = (Date.parse(booking.response.holdExpiresAt) - Date.now()) / 3_600_000;
    expect(Math.round(hours)).toBe(48);
    const methods = await http(app).get('/api/public/payments/methods').set(guestAuth(booking));
    expect(methods.body.data).toEqual({ payfast: false, snapscan: false, eft: false, testMode: false });
    await settle();
    expect(await rows('SmartAlert', { property_id: bare.id, alert_type: 'payment_problem' })).toHaveLength(1);
    const emails = await rows('Notification', { booking_id: booking.id, recipient_type: 'guest', channel: 'email' });
    expect(emails.filter((n) => /30 minutes/.test(n.body))).toEqual([]);
  });

  it('splits a confirmed EFT over the rooms of a group', async () => {
    const eft = await openHouse({
      eft_enabled: true, eft_bank_name: 'FNB', eft_account_holder: 'Example', eft_account_number: '62000000000',
    });
    const booking = await bookOnline(eft, 2);
    const started = await http(app).post(`/api/properties/${eft.id}/payments/eft`).set(eft.auth).send({ bookingId: booking.id, paymentType: 'deposit' });
    expect([started.status, started.body.error]).toEqual([201, undefined]);
    const [pending] = await rows('Payment', { booking_id: booking.id });
    const confirmed = await http(app).patch(`/api/properties/${eft.id}/payments/${pending.id}/confirm-eft`).set(eft.auth).send({});
    expect([confirmed.status, confirmed.body.error]).toEqual([200, undefined]);
    for (const room of await rows('Booking', { group_id: booking.group_id })) {
      const paid = await rows('Payment', { booking_id: room.id, status: 'completed' });
      expect(paid.map((p) => [Number(p.amount), p.provider])).toEqual([[500, 'eft']]);
    }
  });

  it('counts VAT only for a VAT-registered property', async () => {
    const summary = async () =>
      (await http(app).get(`/api/properties/${house.id}/reports/financial-summary`).set(house.auth).query({ startDate: day(-1), endDate: day(1) })).body.data;
    expect(await summary()).toMatchObject({ vatRate: 0, vatAmount: 0 });
    const set = (vat_number: string) => http(app).patch(`/api/properties/${house.id}`).set(house.auth).send({ vat_number });
    expect((await set('123')).status).toBe(400);
    expect((await set('4123456789')).status).toBe(200);
    const registered = await summary();
    expect(registered.vatRate).toBe(15);
    expect(registered.vatAmount).toBeGreaterThan(0);
  });

  it('makes one booking when the same request is sent twice', async () => {
    const from = (nextDay += 2);
    const body = {
      propertySlug: house.slug, roomTypeId: house.typeId, requestId: randomUUID(),
      checkIn: day(from), checkOut: day(from + 1), guestCount: 1,
      guest: { firstName: 'Twice', lastName: 'Sent', email: `twice-${randomBytes(4).toString('hex')}@example.com` },
    };
    const send = (over: Json = {}) => http(app).post('/api/public/bookings').send({ ...body, ...over });
    const together = await Promise.all([send(), send(), send()]);
    const later = await send();
    const all = [...together, later];
    expect(all.map((r) => [r.status, r.body.error])).toEqual(all.map(() => [201, undefined]));
    expect(new Set(all.map((r) => r.body.data.reference_number)).size).toBe(1);
    expect(new Set(all.map((r) => r.body.data.depositAmount)).size).toBe(1);
    expect(later.body.data.guestSession?.token).toBeTruthy();
    expect(await rows('Booking', { request_id: body.requestId })).toHaveLength(1);

    const stranger = await send({ guest: { ...body.guest, email: 'someone-else@example.com' } });
    expect(stranger.status).toBe(409);
    expect(JSON.stringify(stranger.body)).not.toContain(later.body.data.reference_number);

    expect((await send({ requestId: randomUUID() })).body.data?.reference_number).not.toBe(later.body.data.reference_number);
  });

  it('stores the consent a guest gives when booking online', async () => {
    const booking = await bookOnline(house);
    const [consent, ...more] = await rows('GuestConsent', { guest_id: booking.guest_id });
    expect(more).toEqual([]);
    expect(consent).toMatchObject({ property_id: house.id, consent_type: 'data_processing', status: 'granted' });
    expect(consent.ip_address).toBeTruthy();
  });

  it('refuses to switch on a payment method that is not filled in', async () => {
    const bare = await openHouse({});
    for (const body of [{ payfastEnabled: true }, { eftEnabled: true }]) {
      const res = await http(app).patch(`/api/properties/${bare.id}/payment-settings`).set(bare.auth).send(body);
      expect(res.status).toBe(400);
    }
  });

  it('records a failed email and tells the owner when email is not connected', async () => {
    const booking = await bookOnline(house);
    await until(async () => {
      const emails = await rows('Notification', { booking_id: booking.id, channel: 'email' });
      return emails.length > 0 && emails.every((n) => n.status !== 'pending');
    });
    const sent = await rows('Notification', { booking_id: booking.id, channel: 'email' });
    expect(sent.length).toBeGreaterThan(0);
    expect(new Set(sent.map((n) => n.status))).toEqual(new Set(['failed']));
    expect((await rows('SmartAlert', { property_id: house.id, alert_type: 'email_failed' })).length).toBeGreaterThan(0);
  });
});

describeWithDb('Property pages', () => {
  let house: House;

  beforeAll(async () => {
    app = await createE2eApp();
    db = app.get(DataSource);
    house = await openHouse(PAYFAST);
  });
  afterAll(() => app?.close());

  it('keeps the booking address when a published property is renamed', async () => {
    const res = await http(app).patch(`/api/properties/${house.id}`).set(house.auth).send({ name: 'A New Name' });
    expect([res.status, res.body.data.slug]).toEqual([200, house.slug]);
  });

  it('shows nothing to the public while a property is unpublished', async () => {
    const dates = `checkIn=${day(5)}&checkOut=${day(6)}`;
    const pages = ['', `/availability?${dates}`, '/rate-plans', '/guestbook'];
    const read = () => Promise.all(pages.map((p) => http(app).get(`/api/public/properties/${house.slug}${p}`)));
    expect((await read()).map((r) => r.status)).toEqual([200, 200, 200, 200]);
    await db.getRepository('Property').update(house.id, { is_published: false });
    expect((await read()).map((r) => r.status)).toEqual([404, 404, 404, 404]);
  });

  it('renames a rate period and exports refunds as CSV', async () => {
    const period = await insert('RatePeriod', { property_id: house.id, name: 'Old', price_modifier: 10, start_date: day(30), end_date: day(40) });
    const renamed = await http(app).patch(`/api/properties/${house.id}/rate-periods/${period.id}`).set(house.auth).send({ name: 'New' });
    expect([renamed.status, renamed.body.data?.name]).toEqual([200, 'New']);
    const csv = await http(app).get(`/api/properties/${house.id}/reports/export/csv`).set(house.auth)
      .query({ type: 'refunds', startDate: day(-30), endDate: day(0) });
    expect([csv.status, csv.text.split('\n')[0].trim()]).toEqual([200, '"Reason","Refunds","Amount"']);
  });

  it('uses the rate plan and extras staff choose', async () => {
    const plan = await insert('RatePlan', { property_id: house.id, room_type_id: house.typeId, name: 'Half price', price_modifier_percent: -50 });
    const extra = await insert('Package', { property_id: house.id, name: 'Breakfast', price: 100 });
    const [room] = await rows('Room', { property_id: house.id });
    const res = await http(app).post(`/api/properties/${house.id}/bookings/create`).set(house.auth).send({
      propertyId: house.id, roomId: room.id, checkIn: day(400), checkOut: day(401), source: 'phone', guestCount: 1,
      guest: { firstName: 'A', lastName: 'B' }, ratePlanId: plan.id, packages: [{ packageId: extra.id, quantity: 1 }],
    });
    expect([res.status, Number(res.body.data?.total_price)]).toEqual([201, 600]);
  });
});
