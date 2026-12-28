import { BookingSource } from '../bookings/entities/booking.entity';
import { nameCells } from './columns';
import { parseCsv } from './csv-parser';
import { findConflicts, KnownBooking } from './find-conflicts';
import { ImportRoom, readRows } from './read-rows';
import { templateCsv } from './template';

const today = '2027-03-10';
const rooms: ImportRoom[] = [
  { id: 'r1', name: 'Garden 1', room_type_id: 't', max_occupancy: 2 },
  { id: 'r2', name: 'Garden 2', room_type_id: 't', max_occupancy: 2 },
];
const HEADER =
  'room,check_in,check_out,guest_name,email,phone,guests,total,paid,status,source,reference,notes';
const read = (...lines: string[]) =>
  readRows(
    nameCells(parseCsv([HEADER, ...lines].join('\n'))).rows,
    rooms,
    today,
  );
const codes = (line: string) => {
  const [{ shown }] = read(line);
  return {
    errors: shown.errors.map((e) => e.code),
    warnings: shown.warnings.map((w) => w.code),
  };
};

const booking = (over: Partial<KnownBooking> = {}): KnownBooking => ({
  reference_number: 'AAAA-1111',
  room_id: 'r1',
  check_in: '2027-04-01',
  check_out: '2027-04-04',
  status: 'confirmed',
  source: BookingSource.MANUAL,
  source_ref: null,
  internal_notes: null,
  guest_name: 'Sipho Nkosi',
  guest_email: null,
  ...over,
});
const conflicts = (
  lines: string[],
  known: KnownBooking[] = [],
  blocked: string[] = [],
) => {
  const rows = read(...lines);
  findConflicts(
    rows,
    known,
    blocked.map((date) => ({ room_id: 'r1', date })),
  );
  return rows.map((r) => r.shown.errors.map((e) => e.code));
};

describe('readRows', () => {
  it('reads a complete row', () => {
    const [{ shown, firstName, lastName }] = read(
      'garden  1,2027-04-01,03/04/2027,"van der Merwe, Anna",Anna@Example.com,+27 82 000 0000,2,"R 1 234,50",500,,LekkeSlaap,LS-1,Late arrival',
    );
    expect([firstName, lastName]).toEqual(['Anna', 'van der Merwe']);
    expect(shown).toMatchObject({
      line: 2,
      room: 'Garden 1',
      checkIn: '2027-04-01',
      checkOut: '2027-04-03',
      nights: 2,
      total: 1234.5,
      paid: 500,
      status: 'confirmed',
      source: 'lekkeslaap',
      reference: 'LS-1',
      errors: [],
      warnings: [],
    });
  });

  it.each([
    ['Loft,2027-04-01,2027-04-03,A B,a@b.co,,1,10,,,,,', ['unknown_room']],
    ['Garden 1,2027-02-30,2027-04-03,A B,a@b.co,,1,10,,,,,', ['bad_date']],
    ['Garden 1,2027-04-03,2027-04-03,A B,a@b.co,,1,10,,,,,', ['bad_date']],
    ['Garden 1,2027-03-08,2027-03-10,A B,a@b.co,,1,10,,,,,', ['past_stay']],
    ['Garden 1,2027-04-01,2027-04-03,A B,a@b.co,,1,10,11,,,,', ['overpaid']],
    [
      'Garden 1,2027-04-01,2027-04-03,,a@b.co,,1,,,,,,',
      ['no_guest', 'bad_amount'],
    ],
    [
      'Garden 1,2027-04-01,2027-04-03,A B,a@b.co,,1,10,,checked in,,,',
      ['bad_status'],
    ],
    [
      'Garden 1,2027-04-01,2027-04-03,A B,a@b.co,,1,10,,cancelled,,,',
      ['bad_status'],
    ],
    ['Garden 1,2027-04-01,2027-04-03,A B,a@b.co,,two,10,,,,,', ['bad_guests']],
  ])('refuses %s', (line, errors) =>
    expect(codes(line).errors).toEqual(errors),
  );

  it('names the rooms the property has', () => {
    const [{ shown }] = read('Loft,2027-04-01,2027-04-03,A B,,,1,10,,,,,');
    expect(shown.errors[0].message).toContain('Garden 1, Garden 2');
  });

  it('warns without refusing', () => {
    expect(
      codes('Garden 1,2027-03-09,2027-04-03,A B,,,3,10,,,Facebook,,'),
    ).toEqual({
      errors: [],
      warnings: [
        'already_started',
        'no_email',
        'over_occupancy',
        'unknown_source',
      ],
    });
  });

  it('allows a guest who is in house today, and keeps a pending direct booking off the hold timer', () => {
    expect(
      codes('Garden 1,2027-03-10,2027-03-12,A B,a@b.co,,1,10,,checked_in,,,')
        .errors,
    ).toEqual([]);
    const [{ shown }] = read(
      'Garden 1,2027-04-01,2027-04-03,A B,a@b.co,,1,10,,pending,direct,,',
    );
    expect([shown.source, shown.warnings[0].code]).toEqual([
      'manual',
      'source_changed',
    ]);
  });

  it('reads its own template, and does not import the example', () => {
    const { rows } = nameCells(
      parseCsv(templateCsv('Garden 1; "sea"', today).slice(1)),
    );
    const named = [{ ...rooms[0], name: 'Garden 1; "sea"' }];
    expect(
      readRows(rows, named, today)[0].shown.errors.map((e) => e.code),
    ).toEqual(['example_row']);
  });
});

describe('findConflicts', () => {
  const stay = (
    room: string,
    from: string,
    to: string,
    ref = '',
    guest = 'A B',
  ) => `${room},${from},${to},${guest},,,1,10,,,,${ref},`;

  it('names the booking that has the room, and lets back-to-back stays through', () => {
    expect(
      conflicts([stay('Garden 1', '2027-04-03', '2027-04-05')], [booking()]),
    ).toEqual([['clash']]);
    expect(
      conflicts([stay('Garden 1', '2027-04-04', '2027-04-05')], [booking()]),
    ).toEqual([[]]);
    expect(
      conflicts(
        [stay('Garden 1', '2027-04-03', '2027-04-05')],
        [booking({ status: 'cancelled' })],
      ),
    ).toEqual([[]]);
  });

  it('warns when a calendar feed may already have put this stay in another room', () => {
    const rows = read(
      'Garden 1,2027-04-01,2027-04-04,A B,a@b.co,,1,10,,,airbnb,,',
    );
    findConflicts(
      rows,
      [
        booking({
          room_id: 'r2',
          source: BookingSource.AIRBNB,
          source_ref: 'uid',
        }),
      ],
      [],
    );
    expect(rows[0].shown.errors).toEqual([]);
    expect(rows[0].shown.warnings.map((w) => w.code)).toEqual([
      'maybe_duplicate',
    ]);
  });

  it('refuses blocked nights, but not the morning of departure', () => {
    expect(
      conflicts(
        [stay('Garden 1', '2027-04-01', '2027-04-03')],
        [],
        ['2027-04-02'],
      ),
    ).toEqual([['blocked']]);
    expect(
      conflicts(
        [stay('Garden 1', '2027-04-01', '2027-04-03')],
        [],
        ['2027-04-03'],
      ),
    ).toEqual([[]]);
  });

  it('refuses both rows that want the same room', () => {
    const rows = [
      stay('Garden 1', '2027-04-01', '2027-04-03'),
      stay('Garden 1', '2027-04-02', '2027-04-05'),
      stay('Garden 2', '2027-04-02', '2027-04-05'),
    ];
    expect(conflicts(rows)).toEqual([['clash_in_file'], ['clash_in_file'], []]);
  });

  it('takes one reference for several rooms, but not twice for one room', () => {
    const rows = [
      stay('Garden 1', '2027-04-01', '2027-04-03', 'X1'),
      stay('Garden 2', '2027-04-01', '2027-04-03', 'X1'),
      stay('Garden 2', '2027-05-01', '2027-05-03', 'x1'),
    ];
    expect(conflicts(rows)).toEqual([[], [], ['repeated_reference']]);
  });

  it.each([
    [
      'its source reference',
      booking({
        source_ref: 'import:x1:r1',
        check_in: '2027-06-01',
        check_out: '2027-06-02',
      }),
    ],
    [
      'the reference in its notes',
      booking({
        source_ref: 'uid',
        internal_notes: 'Hi\nPrevious reference: X1, room Garden 1',
        check_in: '2027-06-01',
        check_out: '2027-06-02',
      }),
    ],
    [
      'the same stay and guest',
      booking({
        source_ref: 'uid',
        check_out: '2027-04-03',
        guest_name: 'a  B',
      }),
    ],
    [
      'a cancelled import',
      booking({ source_ref: 'import:x1:r1', status: 'cancelled' }),
    ],
  ])('recognises an imported booking by %s', (_, known) =>
    expect(
      conflicts([stay('Garden 1', '2027-04-01', '2027-04-03', 'X1')], [known]),
    ).toEqual([['already_imported']]),
  );
});
