import axios from 'axios';
import { ConfigService } from '@nestjs/config';
import { ChannexClient } from './channex.client';
import { ChannexAvailabilityValue } from './channex.types';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

function makeConfig(overrides: Record<string, any> = {}): ConfigService {
  const values: Record<string, any> = {
    CHANNEX_API_URL: 'https://staging.channex.io/api/v1',
    CHANNEX_API_KEY: 'test-key',
    CHANNEX_MAX_RETRIES: 3,
    CHANNEX_BACKOFF_BASE_MS: 1,
    CHANNEX_TIMEOUT_MS: 5000,
    ...overrides,
  };
  return {
    get: jest.fn((key: string, def?: any) => (values[key] !== undefined ? values[key] : def)),
  } as unknown as ConfigService;
}

describe('ChannexClient', () => {
  let request: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    request = jest.fn();
    mockedAxios.create.mockReturnValue({ request } as any);
  });

  function buildValues(n: number): ChannexAvailabilityValue[] {
    return Array.from({ length: n }, (_, i) => ({
      property_id: 'p1',
      room_type_id: 'rt1',
      date_from: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
      date_to: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
      availability: 1,
    }));
  }

  it('sets the user-api-key auth header', () => {
    new ChannexClient(makeConfig());
    expect(mockedAxios.create).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: expect.objectContaining({ 'user-api-key': 'test-key' }),
      }),
    );
  });

  it('reports unconfigured when no API key', async () => {
    const client = new ChannexClient(makeConfig({ CHANNEX_API_KEY: '' }));
    expect(client.isConfigured()).toBe(false);
    await expect(client.listProperties()).rejects.toThrow(/not configured/i);
  });

  it('batches availability updates into chunks of 100', async () => {
    request.mockResolvedValue({ data: { data: [] } });
    const client = new ChannexClient(makeConfig());

    const result = await client.updateAvailability(buildValues(250));

    expect(result.sent).toBe(250);
    expect(request).toHaveBeenCalledTimes(3); // 100 + 100 + 50
    const sizes = request.mock.calls.map((c) => c[0].data.values.length);
    expect(sizes).toEqual([100, 100, 50]);
    for (const call of request.mock.calls) {
      expect(call[0].url).toBe('/availability');
      expect(call[0].method).toBe('POST');
    }
  });

  it('batches restriction updates and wraps them in { values }', async () => {
    request.mockResolvedValue({ data: { data: [] } });
    const client = new ChannexClient(makeConfig());

    await client.updateRestrictions([
      { property_id: 'p1', rate_plan_id: 'rp1', date_from: '2026-01-01', date_to: '2026-12-31', rate: 1200 },
    ]);

    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0].url).toBe('/restrictions');
    expect(request.mock.calls[0][0].data.values).toHaveLength(1);
  });

  it('retries on HTTP 429 then succeeds', async () => {
    const err: any = new Error('rate limited');
    err.response = { status: 429, headers: {} };
    request
      .mockRejectedValueOnce(err)
      .mockResolvedValueOnce({ data: { data: [] } });

    const client = new ChannexClient(makeConfig());
    const result = await client.updateAvailability(buildValues(1));

    expect(result.sent).toBe(1);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('does not retry on 4xx (other than 429) and surfaces the error', async () => {
    const err: any = new Error('bad request');
    err.response = { status: 422, headers: {}, data: { errors: { title: ['required'] } } };
    request.mockRejectedValue(err);

    const client = new ChannexClient(makeConfig());
    await expect(client.createProperty({ title: '', currency: 'ZAR' })).rejects.toThrow(/HTTP 422/);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('gives up after maxRetries on repeated 5xx', async () => {
    const err: any = new Error('server error');
    err.response = { status: 503, headers: {} };
    request.mockRejectedValue(err);

    const client = new ChannexClient(makeConfig({ CHANNEX_MAX_RETRIES: 2 }));
    await expect(client.listProperties()).rejects.toThrow(/HTTP 503/);
    expect(request).toHaveBeenCalledTimes(3); // initial + 2 retries
  });
});
