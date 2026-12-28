import { INestApplication } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { DataSource } from 'typeorm';
import { PopiaService } from '../src/modules/guests/popia.service';
import { createE2eApp, describeWithDb } from './support/app';
import { bearer, http } from './support/http';
import { day, registerUser } from './support/tenant';

type Json = Record<string, any>;
type House = Awaited<ReturnType<typeof openHouse>>;

let app: INestApplication;
let db: DataSource;

const insert = (entity: string, values: Json) =>
  db.getRepository(entity).save({ ...values }) as Promise<Json>;

async function openHouse() {
  const slug = `safe-${randomBytes(5).toString('hex')}`;
  const owner = await registerUser(app, slug);
  const property = await insert('Property', {
    name: `${slug} House`,
    slug,
    property_type: 'guesthouse',
    is_active: true,
    is_published: true,
    deposit_required: true,
    deposit_percentage: 50,
  });
  await insert('PropertyUser', { property_id: property.id, user_id: owner.id, role: 'owner' });
  const type = await insert('RoomType', {
    property_id: property.id,
    name: 'Garden Room',
    base_price: 1000,
    max_occupancy: 2,
  });
  const room = await insert('Room', { property_id: property.id, room_type_id: type.id, name: 'Garden 1' });
  return { slug, owner, id: property.id as string, typeId: type.id as string, roomId: room.id as string };
}

const book = (house: House, from: number) =>
  http(app)
    .post(`/api/properties/${house.id}/bookings/create`)
    .set(bearer(house.owner.token))
    .send({
      propertyId: house.id,
      roomId: house.roomId,
      checkIn: day(from),
      checkOut: day(from + 1),
      source: 'phone',
      guestCount: 1,
      guest: { firstName: 'Thandi', lastName: `Guest ${from}` },
    });

const bookOnline = (house: House, from: number, email: string, promoCode?: string) =>
  http(app)
    .post('/api/public/bookings')
    .send({
      propertySlug: house.slug,
      roomTypeId: house.typeId,
      checkIn: day(from),
      checkOut: day(from + 1),
      guestCount: 1,
      guest: { firstName: 'Priya', lastName: 'Online', email },
      promoCode,
    });

describeWithDb('Booking safety', () => {
  let a: House;
  let b: House;

  beforeAll(async () => {
    app = await createE2eApp();
    db = app.get(DataSource);
    [a, b] = [await openHouse(), await openHouse()];
  });
  afterAll(() => app?.close());

  it('lets two properties take bookings at the same moment', async () => {
    const failed: unknown[] = [];
    for (let i = 0; i < 12; i++) {
      const pair = await Promise.all([book(a, 20 + i), book(b, 20 + i)]);
      failed.push(...pair.filter((r) => r.status !== 201).map((r) => r.body.error));
    }
    expect(failed).toEqual([]);
  });

  it('takes every booking when eight properties are busy at once', async () => {
    const houses = await Promise.all(Array.from({ length: 8 }, openHouse));
    const failed: unknown[] = [];
    for (let i = 0; i < 6; i++) {
      const round = await Promise.all(houses.map((house) => book(house, 20 + i)));
      failed.push(...round.filter((r) => r.status !== 201).map((r) => r.body.error));
    }
    expect(failed).toEqual([]);
  }, 60_000);

  it('gives a room to only one of several simultaneous requests', async () => {
    const statuses = (await Promise.all(Array.from({ length: 5 }, () => book(a, 60)))).map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s >= 500)).toHaveLength(0);
  });

  it('counts a promo code once per booking, and not for a booking that failed', async () => {
    const promo = await insert('PromoCode', {
      property_id: a.id,
      code: 'ONCE',
      discount_type: 'percentage',
      discount_value: 10,
      usage_limit: 1,
    });
    const used = async () =>
      ((await db.getRepository('PromoCode').findOneByOrFail({ id: promo.id })) as Json).usage_count;
    const statuses = (
      await Promise.all([90, 92, 94].map((from) => bookOnline(a, from, `promo${from}@example.com`, 'ONCE')))
    ).map((r) => r.status);
    expect(statuses.sort()).toEqual([201, 400, 400]);
    expect(await used()).toBe(1);
  });

  it('tells the guest about the tourism levy before they book', async () => {
    await db.getRepository('TourismLevySettings').upsert(
      {
        property_id: b.id,
        enabled: true,
        levy_name: 'Tourism levy',
        levy_type: 'percentage',
        levy_percent: 2,
        include_in_total: true,
      },
      ['property_id'],
    );
    const res = await http(app)
      .get(`/api/public/properties/${b.slug}/availability`)
      .query({ checkIn: day(100), checkOut: day(101), guests: 1 })
      .expect(200);
    expect(res.body.data.levy).toEqual({ name: 'Tourism levy', fixed: 0, percent: 2 });
    const booked = (await bookOnline(b, 100, 'levy@example.com').expect(201)).body.data;
    expect(booked.grandTotal).toBe(1020);
  });

  it('numbers invoices one after the other', async () => {
    const numbers: string[] = [];
    for (const from of [70, 71]) {
      const booking = (await book(a, from).expect(201)).body.data;
      const res = await http(app)
        .post(`/api/properties/${a.id}/bookings/${booking.id}/invoice`)
        .set(bearer(a.owner.token))
        .send({});
      expect([res.status, res.body.error]).toEqual([201, undefined]);
      numbers.push(res.body.data.invoice_number ?? res.body.data.invoiceNumber);
    }
    expect(numbers.map((n) => n.replace(/^INV-\d{4}-/, ''))).toEqual(['0001', '0002']);
  });

  it('opens the payment details straight away only for a guest the property did not know', async () => {
    const email = `${a.slug}@example.com`;
    const first = (await bookOnline(a, 80, email).expect(201)).body.data;
    expect(first.status).toBe('pending');
    const details = await http(app)
      .get('/api/public/bookings/details')
      .set('Authorization', `Bearer ${first.guestSession.token}`)
      .expect(200);
    expect(details.body.data.referenceNumber).toBe(first.reference_number);

    const second = (await bookOnline(a, 82, email).expect(201)).body.data;
    expect(second.guestSession).toBeNull();
  });

  it('removes a guest from their enquiries when their data is erased', async () => {
    const email = `erase-${b.slug}@example.com`;
    const person = { guest_name: 'Lindiwe Dube', email, phone: '0820000000', message: 'Private', channel: 'email' };
    const guest = await insert('Guest', { property_id: b.id, first_name: 'Lindiwe', last_name: 'Dube', email });
    const own = await insert('Enquiry', { ...person, property_id: b.id });
    const elsewhere = await insert('Enquiry', { ...person, property_id: a.id });
    const ownerEmail = await insert('Notification', {
      property_id: b.id,
      recipient_type: 'owner',
      channel: 'email',
      template: 'smart_alert',
      subject: 'New enquiry from Lindiwe Dube',
      body: `Lindiwe Dube <a href="http://x/dashboard/enquiries/${own.id}">Open</a>`,
    });

    await app.get(PopiaService).performErasure(guest.id);

    const read = (id: string) => db.getRepository('Enquiry').findOneByOrFail({ id }) as Promise<Json>;
    expect(await read(own.id)).toMatchObject({ guest_name: 'Anonymised Guest', email: null, phone: null, message: null });
    expect(await db.getRepository('Notification').findOneByOrFail({ id: ownerEmail.id })).toMatchObject({ subject: '[erased]', body: '[erased]' });
    expect(await read(elsewhere.id)).toMatchObject({ guest_name: 'Lindiwe Dube', email });
  });
});
