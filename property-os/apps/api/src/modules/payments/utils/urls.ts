/** Minimal config reader so this works with ConfigService or a plain map in tests. */
export interface UrlConfig {
  get<T = string>(key: string): T | undefined;
}

/**
 * Public base URL of the API including the global `/api` prefix (main.ts setGlobalPrefix).
 * API_URL is the API's public origin (e.g. https://api.example.com); a trailing `/api` is
 * tolerated so both `https://x` and `https://x/api` work. Used for PayFast notify_url (B16/C3).
 */
export function apiPublicBaseUrl(config: UrlConfig): string {
  const raw = (config.get<string>('API_URL') || 'http://localhost:3001').replace(/\/+$/, '');
  return raw.endsWith('/api') ? raw : `${raw}/api`;
}
