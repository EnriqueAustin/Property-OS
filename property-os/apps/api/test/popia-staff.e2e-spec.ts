import { INestApplication } from '@nestjs/common';
import { randomBytes, randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { EmailProvider } from '../src/modules/notifications/providers/email.provider';
import { createE2eApp, describeWithDb } from './support/app';
import { bearer, http } from './support/http';
import { day, registerUser } from './support/tenant';

type Json = Record<string, any>;
type House = Awaited<ReturnType<typeof openHouse>>;

const send = jest.fn();
let app: INestApplication;
let db: DataSource;

const insert = (entity: string, values: Json) =>
  db.getRepository(entity).save({ ...values }) as Promise<Json>;

async function openHouse() {
  const slug = `popia-${randomBytes(5).toString('hex')}`;
  const owner = await registerUser(app, slug);
  const manager = await registerUser(app, slug);
  const property = await insert('Property', {
    name: `${slug} House`,
    slug,
    property_type: 'guesthouse',
    is_active: true,
  });
  const property_id = property.id as string;
  for (const [user, role] of [
    [owner, 'owner'],
    [manager, 'manager'],
  ] as const) {
    await insert('PropertyUser', { property_id, user_id: user.id, role });
  }
  const type = await insert('RoomType', {
    property_id,
    name: 'Garden Room',
    base_price: 1000,
    max_occupancy: 2,
  });
  const room = await insert('Room', {
    property_id,
    room_type_id: type.id,
    name: 'Garden 1',
  });
  return {
    slug,
    owner,
    manager,
    id: property_id,
    typeId: type.id as string,
    roomId: room.id as string,
  };
}

const letters = () =>
  randomBytes(6)
    .toString('hex')
    .replace(/\d/g, (d) => 'ghijklmnop'[Number(d)]);

function newPerson() {
  const digits = String(Math.floor(Math.random() * 1e8)).padStart(8, '3');
  return {
    first: `Zan${letters()}`,
    last: `O'Nk${letters()}`,
    email: `z.${letters()}@example.com`,
    phone: `+278${digits}`,
    local: `08${digits.slice(0, 1)} ${digits.slice(1, 4)} ${digits.slice(4)}`,
    /** Marks details that identify the guest without naming them. */
    secret: letters(),
    idNumber: `9001${Math.floor(1e8 + Math.random() * 8e8)}`,
  };
}
type Person = ReturnType<typeof newPerson>;

const addGuest = (house: House, who: Person, more: Json = {}) =>
  insert('Guest', {
    property_id: house.id,
    first_name: who.first,
    last_name: who.last,
    email: who.email,
    phone: who.phone,
    id_number: who.idNumber,
    id_type: 'passport',
    country: 'ZA',
    ...more,
  });

let offset = -400;
const addBooking = (house: House, guest: Json, more: Json = {}) => {
  offset += 3;
  return insert('Booking', {
    property_id: house.id,
    room_id: house.roomId,
    guest_id: guest.id,
    reference_number: randomBytes(5).toString('hex').toUpperCase(),
    check_in: day(offset),
    check_out: day(offset + 2),
    nights: 2,
    nightly_rate: 1000,
    total_price: 2345.67,
    status: 'checked_out',
    source: 'phone',
    ...more,
  });
};

const path = (house: House, guestId: string, action: string) =>
  `/api/properties/${house.id}/guests/${guestId}/${action}`;
const exportOf = (house: House, guestId: string, token = house.owner.token) =>
  http(app)
    .get(path(house, guestId, 'data-export'))
    .set(bearer(token));
const erase = (
  house: House,
  guestId: string,
  confirm: string,
  token = house.owner.token,
) =>
  http(app)
    .post(path(house, guestId, 'erase'))
    .set(bearer(token))
    .send({ confirm, reason: 'guest_request' });

/** Every text or JSON cell in the whole database that still holds one of the strings. */
async function whereFound(strings: string[]): Promise<string[]> {
  const columns: { t: string; c: string }[] = await db.query(
    `SELECT c.table_name AS t, c.column_name AS c
       FROM information_schema.columns c
       JOIN information_schema.tables b USING (table_schema, table_name)
      WHERE c.table_schema = 'public' AND b.table_type = 'BASE TABLE'
        AND c.data_type IN ('text', 'character varying', 'json', 'jsonb', 'ARRAY')`,
  );
  const patterns = strings.map((s) => `%${s}%`);
  const found: string[] = [];
  for (const { t, c } of columns) {
    const rows = await db.query(
      `SELECT 1 FROM "${t}" WHERE "${c}"::text ILIKE ANY($1::text[]) LIMIT 1`,
      [patterns],
    );
    if (rows.length) found.push(`${t}.${c}`);
  }
  return found.sort();
}

/** Writes the guest into every place that staff, guests and providers can write to. */
async function plantEverywhere(house: House, guest: Json, who: Person) {
  const { first, last, email, phone, local, idNumber, secret } = who;
  const full = `${first} ${last}`;
  const text = `${full} (${email}, ${local}, id ${idNumber})`;
  const property_id = house.id;
  const booking = await addBooking(house, guest, {
    special_requests: `${text} ${secret} allergy`,
    internal_notes: text,
    dietary_requirements: `${secret} allergy`,
    vehicle_registration: secret.toUpperCase(),
    cancellation_reason: text,
  });
  const booking_id = booking.id;
  const payment = await insert('Payment', {
    property_id,
    booking_id,
    amount: 500.25,
    payment_type: 'deposit',
    provider: 'payfast',
    status: 'completed',
    eft_reference: `${last} deposit`,
    notes: `Paid by ${first}`,
    provider_data: {
      itn: {
        name_first: `Payer${secret}`,
        name_last: last,
        email_address: email,
        amount_gross: '500.25',
        pf_payment_id: '1089250',
      },
    },
  });
  await insert('Refund', {
    property_id,
    booking_id,
    original_payment_id: payment.id,
    amount: 12.5,
    reason: 'overcharge',
    reason_details: text,
    notes: text,
    provider_data: { mode: 'manual', error: `Unknown payer ${email}` },
    requested_by: house.owner.id,
    status: 'completed',
  });
  const folio = await insert('FolioItem', {
    property_id,
    booking_id,
    category: 'minibar',
    description: `Wine for ${last}`,
    notes: text,
    void_reason: `Charged to ${full} by mistake`,
    amount: 40,
    quantity: 1,
    total: 40,
    posted_by: house.owner.id,
  });
  await insert('Invoice', {
    property_id,
    booking_id,
    invoice_number: `INV-${randomBytes(4).toString('hex')}`,
    invoice_type: 'tax_invoice',
    status: 'issued',
    issue_date: day(0),
    due_date: day(7),
    subtotal: 2000.5,
    vat_amount: 345.17,
    total: 2345.67,
    line_items: [
      { description: `Room for ${full}`, quantity: 2, unit_price: 1000 },
    ],
    guest_details: { name: full, email, phone },
    notes: `Attention ${last}`,
  });
  await insert('Review', {
    property_id,
    booking_id,
    guest_id: guest.id,
    overall_rating: 4,
    comment: `Signed, ${full}`,
    owner_response: `Dear ${first}, thank you`,
    status: 'published',
  });
  await insert('GuestConsent', {
    property_id,
    guest_id: guest.id,
    consent_type: 'marketing_email',
    status: 'granted',
    purpose: 'news',
    ip_address: '203.0.113.77',
    user_agent: `Browser ${secret}`,
  });
  await insert('AbandonedBooking', {
    property_id,
    email: email.toUpperCase(),
    first_name: first,
    last_name: last,
    step_reached: 2,
  });
  const enquiry = await insert('Enquiry', {
    property_id,
    guest_name: full,
    phone: local,
    channel: 'phone',
    message: text,
    guest_count: 1,
    status: 'booked',
  });
  await insert('EnquiryQuote', {
    property_id,
    enquiry_id: enquiry.id,
    booking_id,
    room_type_id: house.typeId,
    check_in: day(10),
    check_out: day(12),
    nights: 2,
    guest_count: 1,
    suggested_total: 2000,
    total: 1900,
    note: `For ${first}`,
    emailed_to: email,
    expires_at: new Date(),
    token_hash: randomBytes(32).toString('hex'),
    token_encrypted: 'x',
  });
  const notification = {
    property_id,
    channel: 'email',
    template: 'booking_confirmation',
    status: 'failed',
    subject: `Booking for ${full}`,
    // Bodies are stored as HTML, with the apostrophe escaped.
    body: `<p>${full.replace("'", '&#39;')}</p>`,
    error_message: `Rejected: ${email}`,
  };
  await insert('Notification', {
    ...notification,
    booking_id,
    recipient_type: 'guest',
    recipient_email: email,
    recipient_phone: phone,
  });
  await insert('Notification', {
    ...notification,
    recipient_type: 'owner',
    recipient_email: `${house.slug}@example.com`,
  });
  await insert('Notification', {
    ...notification,
    recipient_type: 'guest',
    recipient_phone: phone.replace('+', '00'),
  });
  await insert('HousekeepingTask', {
    property_id,
    room_id: house.roomId,
    title: `Extra bed for ${full}`,
    notes: `Call ${local}`,
    resolution_notes: `Done, told Mrs ${last}`,
    task_type: 'maintenance',
    due_date: day(0),
  });
  await insert('HousekeepingTask', {
    property_id,
    room_id: house.roomId,
    booking_id,
    title: `Bring ${first} a cot`,
    notes: `${secret} allergy`,
    task_type: 'maintenance',
    due_date: day(0),
  });
  await insert('SmartAlert', {
    property_id,
    alert_type: 'low_occupancy',
    title: `${full} cancelled`,
    message: text,
    metadata: { who: full, phones: [phone] },
  });
  await insert('RoomAvailability', {
    room_id: house.roomId,
    date: day(500),
    status: 'blocked',
    blocked_reason: `Held for ${full}`,
  });
  const audits: Json[] = [
    {
      entity_type: 'booking',
      entity_id: booking_id,
      old_values: { special_requests: `${secret} allergy`, total_price: 1000 },
      new_values: { reason: `${first} is ill`, total_price: 2345.67 },
    },
    {
      entity_type: 'folio_item',
      entity_id: folio.id,
      new_values: { reason: `${secret} allergy` },
    },
    {
      entity_type: 'folio_item',
      entity_id: randomUUID(),
      old_values: { booking_id, description: last },
    },
    {
      entity_type: 'property',
      entity_id: property_id,
      new_values: { text: [{ deep: text }] },
    },
  ];
  for (const entry of audits)
    await insert('AuditLog', { property_id, action: 'modify', ...entry });

  const channel = await insert('Channel', {
    property_id,
    type: 'ical',
    name: 'Calendar',
    status: 'active',
    last_sync_error: `Clash with ${full}`,
  });
  await insert('SyncLog', {
    channel_id: channel.id,
    direction: 'import',
    status: 'failed',
    error_message: `Clash with ${full}`,
    details: { summary: full, count: 3 },
  });
  await insert('ChannexRevision', {
    property_id,
    booking_id,
    revision_id: randomUUID(),
    revision_status: 'new',
    processing_status: 'failed',
    error_message: `No room for ${full}`,
  });
  const connection = await insert('AccountingConnection', {
    property_id,
    provider_type: 'xero',
    status: 'active',
    last_error: `Contact ${email} rejected`,
  });
  await insert('AccountingMapping', {
    connection_id: connection.id,
    entity_type: 'contact',
    internal_id: guest.id,
    provider_ref: 'xero-1',
    last_error: `Contact ${email} rejected`,
  });
  await insert('AccountingSyncLog', {
    connection_id: connection.id,
    direction: 'push',
    entity_type: 'contact',
    status: 'failed',
    error_message: `Contact ${full} rejected`,
  });
  const neighbour = await addGuest(house, newPerson(), {
    notes: `Travels with ${full}, ${local}`,
  });
  await addBooking(house, neighbour, {
    internal_notes: `Next to ${last}, ${first}. Likes tea`,
    status: 'confirmed',
  });
  return { booking, neighbour };
}

const amounts = (house: House) =>
  db.query(
    `SELECT 'booking' AS t, total_price::text AS amount FROM bookings WHERE property_id = $1
     UNION ALL SELECT 'payment', amount::text FROM payments WHERE property_id = $1
     UNION ALL SELECT 'refund', amount::text FROM refunds WHERE property_id = $1
     UNION ALL SELECT 'folio', total::text FROM folio_items WHERE property_id = $1
     UNION ALL SELECT 'invoice', concat_ws('|', invoice_number, subtotal, vat_amount, total) FROM invoices WHERE property_id = $1
     ORDER BY 1, 2`,
    [house.id],
  );

describeWithDb('Guest data requests handled by the property', () => {
  let house: House;
  let other: House;

  beforeAll(async () => {
    app = await createE2eApp([[EmailProvider, { send, sendNow: send }]]);
    db = app.get(DataSource);
    [house, other] = [await openHouse(), await openHouse()];
  });
  beforeEach(() => send.mockReset().mockResolvedValue({ success: true }));
  afterAll(() => app?.close());

  it('erases the guest from every table and keeps the amounts', async () => {
    const who = newPerson();
    const guest = await addGuest(house, who, { notes: `VIP ${who.first}` });
    const { booking, neighbour } = await plantEverywhere(house, guest, who);
    const strings = [
      who.first,
      who.last,
      who.last.replace("'", '&#39;'),
      who.email,
      who.phone,
      who.phone.slice(3),
      who.local,
      who.idNumber,
      who.secret,
    ];
    expect((await whereFound(strings)).length).toBeGreaterThan(40);
    const before = await amounts(house);

    const res = await erase(house, guest.id, who.last).expect(200);
    expect(res.body.data).toEqual({ guestId: guest.id, erased: true });

    expect(await whereFound(strings)).toEqual([]);
    expect(await amounts(house)).toEqual(before);
    const [saved] = await db.query(
      `SELECT first_name, last_name, phone, id_number, id_type FROM guests WHERE id = $1`,
      [guest.id],
    );
    expect(saved).toEqual({
      first_name: 'Anonymised',
      last_name: 'Guest',
      phone: null,
      id_number: null,
      id_type: null,
    });
    const [payment] = await db.query(
      `SELECT provider_data->'itn' AS itn FROM payments WHERE booking_id = $1`,
      [booking.id],
    );
    expect(payment.itn).toMatchObject({
      amount_gross: '500.25',
      pf_payment_id: '1089250',
      name_first: '[erased]',
    });
    const [near] = await db.query(
      `SELECT b.internal_notes, g.first_name, g.email FROM guests g JOIN bookings b ON b.guest_id = g.id WHERE g.id = $1`,
      [neighbour.id],
    );
    expect(near).toEqual({
      internal_notes: 'Next to [erased]. Likes tea',
      first_name: neighbour.first_name,
      email: neighbour.email,
    });

    const [entry] = await db.query(
      `SELECT user_id, new_values FROM audit_log WHERE entity_id = $1 AND action = 'guest.erased'`,
      [guest.id],
    );
    expect(entry).toEqual({
      user_id: house.owner.id,
      new_values: { reason: 'guest_request' },
    });
    expect((await erase(house, guest.id, 'Guest')).status).toBe(409);
  });

  it('erases a guest who never gave an email address', async () => {
    const who = newPerson();
    const guest = await addGuest(house, who, { email: null, id_number: null });
    await addBooking(house, guest);
    await erase(house, guest.id, who.last.toUpperCase()).expect(200);
    expect(await whereFound([who.last, who.phone])).toEqual([]);
  });

  it.each(['pending', 'confirmed', 'checked_in'])(
    'waits while the guest has a %s booking',
    async (status) => {
      const who = newPerson();
      const guest = await addGuest(house, who);
      await addBooking(house, guest, { status });
      expect((await erase(house, guest.id, who.last)).status).toBe(409);
      expect(await whereFound([who.email])).toEqual(['guests.email']);
    },
  );

  it('needs the right surname and a listed reason', async () => {
    const who = newPerson();
    const guest = await addGuest(house, who);
    expect((await erase(house, guest.id, 'Someone')).status).toBe(400);
    const free = await http(app)
      .post(path(house, guest.id, 'erase'))
      .set(bearer(house.owner.token))
      .send({ confirm: who.last, reason: `${who.first} asked` });
    expect(free.status).toBe(400);
    expect(await whereFound([who.email])).toEqual(['guests.email']);
  });

  it('exports what is held, with the ID number masked, and logs it', async () => {
    const house = await openHouse();
    const who = newPerson();
    const guest = await addGuest(house, who);
    await plantEverywhere(house, guest, who);
    const res = await exportOf(house, guest.id).expect(200);
    const data = res.body.data as Json;
    expect(data.personalData).toMatchObject({
      firstName: who.first,
      email: who.email,
      idType: 'passport',
      idNumber: expect.stringMatching(/^\*+\d{4}$/),
    });
    for (const part of [
      'bookings',
      'payments',
      'refunds',
      'extras',
      'invoices',
      'reviews',
      'enquiries',
      'quotes',
      'unfinishedBookings',
      'consents',
    ]) {
      expect([part, data[part].length]).toEqual([part, 1]);
    }
    expect(data.notifications).toHaveLength(2);
    expect(data.payments[0]).toMatchObject({ paid_by_email: who.email });
    expect(data.staffNotes.bookings).toHaveLength(1);

    const log = await db.query(
      `SELECT user_id, old_values, new_values FROM audit_log WHERE entity_id = $1 AND action = 'guest.data_exported'`,
      [guest.id],
    );
    expect(log).toEqual([
      { user_id: house.owner.id, old_values: null, new_values: null },
    ]);
  });

  it('is for owners, and only for guests of their own property', async () => {
    const who = newPerson();
    const guest = await addGuest(house, who);
    for (const [status, act] of [
      [403, () => exportOf(house, guest.id, house.manager.token)],
      [403, () => erase(house, guest.id, who.last, house.manager.token)],
      [403, () => exportOf(house, guest.id, other.owner.token)],
      [404, () => exportOf(other, guest.id)],
      [404, () => erase(other, guest.id, who.last)],
    ] as const) {
      const res = await act();
      expect(res.status).toBe(status);
      expect(res.text).not.toContain(who.first);
    }
    expect(await whereFound([who.email])).toEqual(['guests.email']);
  });
});
