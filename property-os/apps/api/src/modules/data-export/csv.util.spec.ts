import { escapeCsvField, csvRow } from './csv.util';

describe('escapeCsvField', () => {
  it('passes through plain values', () => {
    expect(escapeCsvField('hello')).toBe('hello');
    expect(escapeCsvField(42)).toBe('42');
    expect(escapeCsvField(true)).toBe('true');
  });

  it('returns empty string for null/undefined', () => {
    expect(escapeCsvField(null)).toBe('');
    expect(escapeCsvField(undefined)).toBe('');
  });

  it('quotes values containing commas, quotes or newlines', () => {
    expect(escapeCsvField('a,b')).toBe('"a,b"');
    expect(escapeCsvField('line1\nline2')).toBe('"line1\nline2"');
    expect(escapeCsvField('say "hi"')).toBe('"say ""hi"""');
  });

  it('prefixes formula-injection triggers with a single quote', () => {
    expect(escapeCsvField('=1+1')).toBe("'=1+1");
    expect(escapeCsvField('+calc')).toBe("'+calc");
    expect(escapeCsvField('-cmd')).toBe("'-cmd");
    expect(escapeCsvField('@foo')).toBe("'@foo");
  });

  it('both de-fangs a formula and quotes when it also contains a comma', () => {
    // leading '=' is prefixed with ', then the whole thing is quoted for the comma
    expect(escapeCsvField('=HYPERLINK(1,2)')).toBe('"\'=HYPERLINK(1,2)"');
  });

  it('serialises dates and objects', () => {
    const d = new Date('2027-01-10T00:00:00.000Z');
    expect(escapeCsvField(d)).toBe('2027-01-10T00:00:00.000Z');
    expect(escapeCsvField({ a: 1 })).toBe('"{""a"":1}"');
  });
});

describe('csvRow', () => {
  it('joins fields with commas and a CRLF terminator', () => {
    expect(csvRow(['a', 'b', 'c'])).toBe('a,b,c\r\n');
  });

  it('escapes each field', () => {
    expect(csvRow(['=x', 'a,b'])).toBe('\'=x,"a,b"\r\n');
  });
});
