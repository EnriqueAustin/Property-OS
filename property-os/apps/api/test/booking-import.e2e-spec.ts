import { INestApplication } from '@nestjs/common';
import { randomBytes } from 'crypto';
import type { Response } from 'supertest';
import { DataSource } from 'typeorm';
import { BookingsCleanupService } from '../src/modules/bookings/bookings-cleanup.service';
import { ChannexClient } from '../src/modules/channels/channex/channex.client';
import { EmailProvider } from '../src/modules/notifications/providers/email.provider';
import { createE2eApp, describeWithDb } from './support/app';
import { bearer, http } from './support/http';
import { day, registerUser } from './support/tenant';

type Json = Record<string, any>;
type House = Awaited<ReturnType<typeof openHouse>>;

const HEADER =
  'room;check_in;check_out;guest_name;email;phone;guests;total;paid;status;source;reference;notes';
const channex = {
  isConfigured: () => true,
  updateAvailability: jest.fn((values: Json[]) =>
    Promise.resolve({ sent: values.length }),
  ),
  updateRestrictions: jest.fn(() => Promise.resolve({ sent: 0 })),
};
const email = { send: jest.fn(() => Promise.resolve({ success: true })) };

let app: INestApplication;
let db: DataSource;

const insert = (entity: string, values: Json) =>
  db.getRepository(entity).save({ ...values }) as Promise<Json>;

async function openHouse() {
  const slug = `import-${randomBytes(5).toString('hex')}`;
  const owner = await registerUser(app, slug);
  const property = await insert('Property', {
    name: `${slug} House`,
    slug,
    property_type: 'guesthouse',
    is_active: true,
    is_published: true,
  });
  await insert('PropertyUser', {
    property_id: property.id,
    user_id: owner.id,
    role: 'owner',
  });
  await db.getRepository('TourismLevySettings').upsert(
    {
      property_id: property.id,
      enabled: true,
      levy_name: 'Levy',
      levy_type: 'percentage',
      levy_percent: 2,
      include_in_total: true,
    },
    ['property_id'],
  );
  const type = await insert('RoomType', {
    property_id: property.id,
    name: 'Garden',
    base_price: 1000,
    max_occupancy: 2,
  });
  const room = (name: string) =>
    insert('Room', { property_id: property.id, room_type_id: type.id, name });
  const [one, two, own] = [
    await room('Garden 1'),
    await room('Garden 2'),
    await room(`Only ${slug}`),
  ];
  return {
    slug,
    token: owner.token,
    id: property.id as string,
    typeId: type.id as string,
    rooms: {
      one: one.id as string,
      two: two.id as string,
      own: own.id as string,
    },
  };
}

interface Row {
  room?: string;
  from: number;
  to: number;
  guest?: string;
  email?: string;
  total?: string;
  paid?: string;
  status?: string;
  source?: string;
  ref?: string;
}
const file = (...rows: Row[]) =>
  [
    HEADER,
    ...rows.map((r) =>
      [
        r.room ?? 'Garden 1',
        day(r.from),
        day(r.to),
        r.guest ?? 'Anna Botha',
        r.email,
        '',
        2,
        r.total ?? '2000',
        r.paid,
        r.status,
        r.source,
        r.ref,
        '',
      ].join(';'),
    ),
  ].join('\r\n');

const post = (
  house: House,
  path: string,
  csv: string,
  fields: Record<string, string> = {},
) => {
  const req = http(app)
    .post(`/api/properties/${house.id}/bookings/import${path}`)
    .set(bearer(house.token));
  for (const [name, value] of Object.entries(fields))
    void req.field(name, value);
  return req.attach('file', Buffer.from(csv), 'bookings.csv');
};
const preview = (house: House, csv: string) => post(house, '/preview', csv);
const load = (house: House, csv: string, skipErrors?: boolean) =>
  post(house, '', csv, skipErrors ? { skipErrors: 'true' } : {});

const data = (res: Response) => (res.body as { data: Json }).data;
const codes = (rows: Json[]) =>
  rows.map((r) => (r.errors as Json[]).map((e) => e.code as string));
const count = (entity: string, house: House) =>
  db.getRepository(entity).countBy({ property_id: house.id });
const nights = (
  roomId: string,
): Promise<{ status: string; booking_id: string | null }[]> =>
  db.query(
    `SELECT status, booking_id FROM room_availability WHERE room_id = $1 AND status <> 'available' ORDER BY date`,
    [roomId],
  );

async function written(house: House) {
  const tables = [
    'Booking',
    'Guest',
    'Payment',
    'Notification',
    'FolioItem',
    'TourismLevyRecord',
    'AuditLog',
  ];
  return Object.fromEntries(
    await Promise.all(tables.map(async (t) => [t, await count(t, house)])),
  );
}

describeWithDb('Booking import', () => {
  let house: House;

  beforeAll(async () => {
    app = await createE2eApp([
      [ChannexClient, channex],
      [EmailProvider, email],
    ]);
    db = app.get(DataSource);
  });
  beforeEach(async () => {
    house = await openHouse();
    jest.clearAllMocks();
  });
  afterAll(() => app?.close());

  it('previews without writing, then saves bookings, nights, guests and payments', async () => {
    const csv = file(
      {
        from: 20,
        to: 22,
        email: 'anna@example.com',
        total: 'R 2 000,50',
        paid: '500,25',
        source: 'LekkeSlaap',
        ref: 'LS-1',
      },
      {
        room: 'garden 2',
        from: -1,
        to: 2,
        guest: 'Sipho Nkosi',
        email: 'ANNA@example.com',
        status: 'checked in',
      },
    );
    const before = await written(house);
    const report = data(await preview(house, csv).expect(200));
    expect(report.totals).toMatchObject({
      rows: 2,
      ready: 2,
      withErrors: 0,
      total: 4000.5,
      paid: 500.25,
      nights: 5,
    });
    expect((report.rows[1].warnings as Json[]).map((w) => w.code)).toEqual([
      'already_started',
      'other_guest_name',
    ]);
    expect(await written(house)).toEqual(before);

    const result = data(await load(house, csv).expect(201));
    expect(result).toMatchObject({ skipped: [], channelsNeedSync: false });
    expect(await written(house)).toEqual({
      ...before,
      Booking: 2,
      Guest: 1,
      Payment: 1,
      AuditLog: before.AuditLog + 1,
    });

    const [first, second] = result.imported as Json[];
    const saved = (await db
      .getRepository('Booking')
      .findOneByOrFail({ id: first.id })) as Json;
    expect(saved).toMatchObject({
      check_in: day(20),
      nights: 2,
      total_price: '2000.50',
      source: 'lekkeslaap',
      status: 'confirmed',
      reference_number: first.referenceNumber,
      internal_notes: 'Previous reference: LS-1, room Garden 1',
    });
    expect(await nights(house.rooms.one)).toEqual(
      Array(2).fill({ status: 'booked', booking_id: first.id }),
    );
    expect(await nights(house.rooms.two)).toEqual(
      Array(3).fill({ status: 'booked', booking_id: second.id }),
    );

    const summary = data(
      await http(app)
        .get(`/api/properties/${house.id}/bookings/${first.id}/payment-summary`)
        .set(bearer(house.token))
        .expect(200),
    );
    expect(summary).toMatchObject({
      totalOwed: 2000.5,
      totalPaid: 500.25,
      balance: 1500.25,
    });
    expect(email.send).not.toHaveBeenCalled();

    const audit = (await db
      .getRepository('AuditLog')
      .findOneByOrFail({ property_id: house.id, action: 'import' })) as Json;
    expect(audit.new_values).toEqual({
      imported: 2,
      skipped: 0,
      withPayment: 1,
    });
  });

  it('refuses a clash with an existing booking and writes nothing, unless told to skip it', async () => {
    const existing = data(
      await http(app)
        .post(`/api/properties/${house.id}/bookings/create`)
        .set(bearer(house.token))
        .send({
          propertyId: house.id,
          roomId: house.rooms.one,
          checkIn: day(30),
          checkOut: day(32),
          source: 'phone',
          guest: { firstName: 'Thandi', lastName: 'Dube' },
        })
        .expect(201),
    );
    await insert('RoomAvailability', {
      room_id: house.rooms.two,
      date: day(31),
      status: 'blocked',
    });
    const csv = file(
      { from: 31, to: 33 },
      { room: 'Garden 2', from: 30, to: 33 },
      { from: 40, to: 41, guest: 'Good Row' },
      { from: -9, to: -7 },
    );
    const before = await written(house);
    const refused = await load(house, csv).expect(400);
    expect(codes(data(refused).rows)).toEqual([
      ['clash'],
      ['blocked'],
      [],
      ['past_stay'],
    ]);
    expect(data(refused).rows[0].errors[0].message).toContain(
      existing.reference_number,
    );
    expect((refused.body as Json).error).toMatchObject({
      code: 'IMPORT_HAS_ERRORS',
    });
    expect(await written(house)).toEqual(before);

    const result = data(await load(house, csv, true).expect(201));
    expect(result.imported).toHaveLength(1);
    expect(codes(result.skipped)).toEqual([
      ['clash'],
      ['blocked'],
      ['past_stay'],
    ]);
    expect(await count('Booking', house)).toBe(2);
  });

  it('writes nothing when saving fails halfway', async () => {
    await db.query(
      `CREATE FUNCTION fail_import_payment() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'payment refused'; END $$ LANGUAGE plpgsql`,
    );
    await db.query(
      `CREATE TRIGGER fail_import_payment BEFORE INSERT ON payments FOR EACH ROW
         WHEN (NEW.property_id = '${house.id}') EXECUTE FUNCTION fail_import_payment()`,
    );
    try {
      const before = await written(house);
      await load(house, file({ from: 20, to: 22, paid: '100' })).expect(500);
      expect(await written(house)).toEqual(before);
      expect(await nights(house.rooms.one)).toEqual([]);
    } finally {
      await db.query('DROP FUNCTION fail_import_payment CASCADE');
    }
  });

  it('does not import the same file twice', async () => {
    const csv = file({ from: 20, to: 22, ref: 'A1' }, { from: 25, to: 26 });
    await load(house, csv).expect(201);
    const again = await load(house, csv, true).expect(400);
    expect(codes(data(again).rows)).toEqual([
      ['already_imported'],
      ['already_imported'],
    ]);
    expect(await count('Booking', house)).toBe(2);
  });

  it('still recognises bookings that a calendar feed has taken over', async () => {
    const csv = file(
      { from: 20, to: 22, source: 'airbnb', ref: 'A1' },
      { from: 25, to: 26, source: 'airbnb', email: 'known@example.com' },
    );
    const { imported } = data(await load(house, csv).expect(201));
    const bookings = db.getRepository('Booking');
    for (const { id } of imported as Json[])
      await bookings.update(id as string, { source_ref: `${id}@airbnb` });
    expect(codes(data(await load(house, csv, true).expect(400)).rows)).toEqual([
      ['already_imported'],
      ['already_imported'],
    ]);

    // The feed can also cancel or move a booking that it has taken over.
    await http(app)
      .post(`/api/properties/${house.id}/bookings/${imported[0].id}/cancel`)
      .set(bearer(house.token))
      .send({ reason: 'Removed from the feed' });
    expect(codes(data(await load(house, csv, true).expect(400)).rows)).toEqual([
      ['already_imported'],
      ['already_imported'],
    ]);
    await bookings.update(imported[0].id as string, {
      check_in: day(50),
      check_out: day(52),
    });
    expect(codes(data(await preview(house, csv).expect(200)).rows)[0]).toEqual([
      'already_imported',
    ]);
    expect(await count('Booking', house)).toBe(2);
  });

  it('creates one set of bookings when the same file is sent several times at once', async () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({
      from: 20 + i * 2,
      to: 21 + i * 2,
      ref: `R${i}`,
      paid: '10',
      guest: `Guest ${i}`,
    }));
    const answers = await Promise.all(
      Array.from({ length: 4 }, () => load(house, file(...rows))),
    );
    expect(answers.map((r) => r.status).sort()).toEqual([201, 400, 400, 400]);
    expect(await written(house)).toMatchObject({
      Booking: 30,
      Guest: 30,
      Payment: 30,
    });
    expect(await nights(house.rooms.one)).toHaveLength(30);
  });

  it('keeps an unpaid pending booking when the hold timer runs', async () => {
    const csv = file({ from: 20, to: 22, status: 'pending', source: 'direct' });
    const [{ id }] = data(await load(house, csv).expect(201))
      .imported as Json[];
    const bookings = db.getRepository('Booking');
    await bookings.update(id as string, {
      booked_at: new Date(Date.now() - 7 * 86_400_000),
    });
    await app.get(BookingsCleanupService).cancelExpiredPendingBookings();
    expect(await bookings.findOneByOrFail({ id })).toMatchObject({
      status: 'pending',
      source: 'manual',
    });
  });

  it("never reaches another property's rooms, guests or bookings", async () => {
    const other = await openHouse();
    await insert('Guest', {
      property_id: other.id,
      first_name: 'Other',
      last_name: 'Guest',
      email: 'shared@example.com',
    });
    const theirs = file({ from: 20, to: 22, ref: 'S1' });
    await load(other, theirs).expect(201);

    for (const room of [`Only ${other.slug}`, other.rooms.one]) {
      const res = await load(
        house,
        file({ room, from: 20, to: 22 }),
        true,
      ).expect(400);
      expect(codes(data(res).rows)).toEqual([['unknown_room']]);
      expect(data(res).rows[0].errors[0].message).toMatch(
        /Your rooms: Garden 1, Garden 2, /,
      );
      expect(data(res).rows[0].errors[0].message).not.toContain(
        `, Only ${other.slug}`,
      );
    }
    await load(
      house,
      file({ from: 20, to: 22, ref: 'S1', email: 'shared@example.com' }),
    ).expect(201);
    expect(await count('Guest', house)).toBe(1);
    await http(app)
      .post(`/api/properties/${other.id}/bookings/import`)
      .set(bearer(house.token))
      .attach('file', Buffer.from(theirs), 'bookings.csv')
      .expect(403);
  });

  it('needs permission for payments as well as bookings', async () => {
    const staff = await registerUser(app, house.slug);
    await insert('PropertyUser', {
      property_id: house.id,
      user_id: staff.id,
      role: 'staff',
      permissions: ['bookings:view', 'bookings:manage'],
    });
    const asStaff = { ...house, token: staff.token };
    await preview(asStaff, file({ from: 20, to: 22 })).expect(403);
    await load(asStaff, file({ from: 20, to: 22 })).expect(403);
  });

  it('sends the taken nights to Channex, and says so when that fails', async () => {
    const channel = await insert('Channel', {
      property_id: house.id,
      type: 'channex',
      name: 'Channex',
      status: 'active',
      channex_property_id: house.slug,
    });
    await insert('ChannelMapping', {
      channel_id: channel.id,
      room_type_id: house.typeId,
      is_active: true,
      sync_availability: true,
      sync_rates: false,
      channex_room_type_id: 'cx-type',
      channex_rate_plan_id: 'cx-plan',
    });
    const first = data(
      await load(house, file({ from: 20, to: 22 })).expect(201),
    );
    expect(first.channelsNeedSync).toBe(false);
    expect(channex.updateAvailability.mock.calls[0][0][0]).toMatchObject({
      property_id: house.slug,
      date_from: day(20),
      availability: 2,
    });

    channex.updateAvailability.mockRejectedValueOnce(
      new Error('Channex is down'),
    );
    const second = data(
      await load(house, file({ from: 25, to: 26 })).expect(201),
    );
    expect(second).toMatchObject({
      channelsNeedSync: true,
      imported: [{ line: 2 }],
    });
    expect(await count('Notification', house)).toBe(0);
  });

  it('offers a template with a real room name, and refuses files it cannot read', async () => {
    const template = await http(app)
      .get(`/api/properties/${house.id}/bookings/import/template.csv`)
      .set(bearer(house.token))
      .expect(200);
    expect(template.text.replace(/^\uFEFF/, '')).toMatch(
      /^room;check_in;check_out;.*\r\nGarden 1;\d{4}-/,
    );
    expect(
      codes(data(await preview(house, template.text).expect(200)).rows),
    ).toEqual([['example_row']]);

    await preview(house, 'PK\u0003\u0004').expect(400);
    await preview(house, 'colour;size\nred;2').expect(400);
    const many = Array.from({ length: 1001 }, () => ({ from: 20, to: 22 }));
    const tooMany = await preview(house, file(...many)).expect(400);
    expect((tooMany.body as Json).error.message).toContain('1001');
    await preview(house, 'x'.repeat(1024 * 1024 + 1)).expect(413);
  });

  it('imports a full-size file in reasonable time', async () => {
    const rows = Array.from({ length: 1000 }, (_, i) => ({
      room: ['Garden 1', 'Garden 2', `Only ${house.slug}`][i % 3],
      from: 20 + Math.floor(i / 3),
      to: 21 + Math.floor(i / 3),
      guest: `Guest ${i}`,
    }));
    const started = Date.now();
    const result = data(await load(house, file(...rows)).expect(201));
    expect(result.imported).toHaveLength(1000);
    expect(Date.now() - started).toBeLessThan(15_000);
  });
});
