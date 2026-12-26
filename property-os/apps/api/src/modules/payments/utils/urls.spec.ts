import { apiPublicBaseUrl } from './urls';

const cfg = (map: Record<string, string | undefined>) => ({ get: (k: string) => map[k] as any });

describe('apiPublicBaseUrl (B16/C3)', () => {
  it('appends the global /api prefix to API_URL', () => {
    expect(apiPublicBaseUrl(cfg({ API_URL: 'https://api.example.com' }))).toBe('https://api.example.com/api');
  });

  it('does not double the prefix and trims trailing slashes', () => {
    expect(apiPublicBaseUrl(cfg({ API_URL: 'https://x.test/api/' }))).toBe('https://x.test/api');
  });

  it('defaults to the local API', () => {
    expect(apiPublicBaseUrl(cfg({}))).toBe('http://localhost:3001/api');
  });
});
