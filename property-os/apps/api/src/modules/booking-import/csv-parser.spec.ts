import { nameCells } from './columns';
import { decodeCsv, parseCsv } from './csv-parser';

const cells = (text: string) => parseCsv(text).map((r) => r.cells);

describe('parseCsv', () => {
  it('reads quotes, embedded commas, doubled quotes and line breaks', () => {
    expect(
      cells('room,notes\r\n"Garden, 1","He said ""hi""\nthen left"\r\n'),
    ).toEqual([
      ['room', 'notes'],
      ['Garden, 1', 'He said "hi"\nthen left'],
    ]);
  });

  it('reads semicolons, tabs and a sep= line', () => {
    expect(cells('room;total\nGarden;1 234,50')).toEqual([
      ['room', 'total'],
      ['Garden', '1 234,50'],
    ]);
    expect(cells('room\ttotal\nGarden\t10')).toEqual([
      ['room', 'total'],
      ['Garden', '10'],
    ]);
    expect(cells('sep=;\nroom;total\nGarden;10')).toEqual([
      ['room', 'total'],
      ['Garden', '10'],
    ]);
  });

  it('skips blank rows and still reports the line a record starts on', () => {
    const records = parseCsv('room,notes\n,\n\n"a","x\ny"\nb,z\n');
    expect(records.map((r) => [r.line, r.cells[0]])).toEqual([
      [1, 'room'],
      [4, 'a'],
      [6, 'b'],
    ]);
  });

  it('refuses a quote that never closes', () => {
    expect(() => parseCsv('room,notes\na,"oops\nb,c')).toThrow(/line 2/);
  });
});

describe('decodeCsv', () => {
  it('drops the byte order mark and reads UTF-8, Windows-1252 and UTF-16', () => {
    expect(decodeCsv(Buffer.from('\uFEFFZoë'))).toBe('Zoë');
    expect(decodeCsv(Buffer.from('Zoë', 'latin1'))).toBe('Zoë');
    expect(decodeCsv(Buffer.from('\uFEFFZoë', 'utf16le'))).toBe('Zoë');
  });

  it('refuses workbooks and other binary files', () => {
    expect(() => decodeCsv(Buffer.from('PK\u0003\u0004'))).toThrow(
      /Excel workbook/,
    );
    expect(() => decodeCsv(Buffer.from([65, 0, 66]))).toThrow(/not a CSV/);
  });
});

describe('nameCells', () => {
  const named = (text: string) => nameCells(parseCsv(text));

  it('matches headers in any case and by their other names', () => {
    const { rows, ignoredColumns } = named(
      'Room Name,ARRIVAL,Departure Date,Surname,Total,Amount,Pax,Colour\nGarden,a,b,Dube,10,99,2,red',
    );
    expect(rows[0]).toMatchObject({
      room: 'Garden',
      check_in: 'a',
      check_out: 'b',
      last_name: 'Dube',
      total: '10',
      guests: '2',
      email: '',
    });
    expect(ignoredColumns).toEqual(['Amount', 'Colour']);
  });

  it('names the columns that are missing, or that are there twice', () => {
    expect(() => named('room,check_in\nx,y')).toThrow(
      /check_out, total, guest_name/,
    );
    expect(() => named('room,arrival,arrive,check_out,total,name\nx')).toThrow(
      /Two columns/,
    );
    expect(() => named('')).toThrow(/empty/);
    expect(() => named('room,check_in,check_out,total,name\n')).toThrow(
      /no bookings/,
    );
  });

  it('marks a row whose comma was not quoted', () => {
    const { rows } = named(
      'room,check_in,check_out,name,total\nG,a,b,Dube,1234,50\nG,a,b,Dube,1234,',
    );
    expect(rows.map((r) => r.misaligned)).toEqual([true, false]);
  });
});
