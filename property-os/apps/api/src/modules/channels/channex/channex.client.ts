import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosInstance, AxiosRequestConfig, AxiosError } from 'axios';
import {
  ChannexAvailabilityValue,
  ChannexListResponse,
  ChannexPropertyAttributes,
  ChannexRatePlanAttributes,
  ChannexRestrictionValue,
  ChannexRevisionAttributes,
  ChannexRoomTypeAttributes,
  ChannexSingleResponse,
} from './channex.types';

const STAGING_URL = 'https://staging.channex.io/api/v1';
const PROD_URL = 'https://app.channex.io/api/v1';

/** Channex limits ARI batches; keep each request well under that. */
const ARI_BATCH_SIZE = 100;

/**
 * Thin, typed HTTP client for the Channex.io API.
 *
 * - Base URL comes from CHANNEX_API_URL, defaulting to staging. Set it to
 *   https://app.channex.io/api/v1 in production.
 * - Auth is the `user-api-key` header with CHANNEX_API_KEY.
 * - Retries with exponential backoff on 429 and 5xx responses and on network
 *   errors.
 */
@Injectable()
export class ChannexClient {
  private readonly logger = new Logger(ChannexClient.name);
  private readonly http: AxiosInstance;
  private readonly maxRetries: number;
  private readonly backoffBaseMs: number;
  readonly baseUrl: string;
  private readonly configured: boolean;

  constructor(private readonly config: ConfigService) {
    this.baseUrl = this.config.get<string>('CHANNEX_API_URL', STAGING_URL);
    const apiKey = this.config.get<string>('CHANNEX_API_KEY', '');
    this.maxRetries = Number(this.config.get('CHANNEX_MAX_RETRIES', 4));
    this.backoffBaseMs = Number(this.config.get('CHANNEX_BACKOFF_BASE_MS', 1000));
    this.configured = !!apiKey;

    this.http = axios.create({
      baseURL: this.baseUrl,
      timeout: Number(this.config.get('CHANNEX_TIMEOUT_MS', 20000)),
      headers: {
        'user-api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
    });
  }

  /** True when an API key is present. Guards callers so we fail with a clear message. */
  isConfigured(): boolean {
    return this.configured;
  }

  get productionUrl(): string {
    return PROD_URL;
  }

  // --- Low-level request with retry/backoff ---------------------------------

  private async request<T>(cfg: AxiosRequestConfig): Promise<T> {
    if (!this.configured) {
      throw new Error(
        'Channex is not configured — set CHANNEX_API_KEY in the environment.',
      );
    }

    let attempt = 0;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      try {
        const res = await this.http.request<T>(cfg);
        return res.data;
      } catch (err) {
        const axErr = err as AxiosError;
        const status = axErr.response?.status;
        const retryable =
          status === 429 || (status !== undefined && status >= 500) ||
          axErr.code === 'ECONNABORTED' ||
          axErr.code === 'ETIMEDOUT' ||
          axErr.code === 'ECONNRESET';

        if (!retryable || attempt >= this.maxRetries) {
          const detail = this.extractError(axErr);
          throw new Error(
            `Channex ${cfg.method ?? 'GET'} ${cfg.url} failed` +
              (status ? ` (HTTP ${status})` : '') +
              (detail ? `: ${detail}` : `: ${axErr.message}`),
          );
        }

        // Respect Retry-After when present, else exponential backoff with jitter.
        const retryAfter = Number(axErr.response?.headers?.['retry-after']);
        const backoff = Number.isFinite(retryAfter) && retryAfter > 0
          ? retryAfter * 1000
          : Math.min(this.backoffBaseMs * 2 ** attempt, 15000) +
            Math.floor(Math.random() * 250);

        attempt++;
        this.logger.warn(
          `Channex ${cfg.method ?? 'GET'} ${cfg.url} retry ${attempt}/${this.maxRetries} in ${backoff}ms` +
            (status ? ` (HTTP ${status})` : ` (${axErr.code})`),
        );
        await this.sleep(backoff);
      }
    }
  }

  private extractError(err: AxiosError): string | undefined {
    const data: any = err.response?.data;
    if (!data) return undefined;
    if (typeof data === 'string') return data;
    if (data.errors) {
      try {
        return JSON.stringify(data.errors);
      } catch {
        return undefined;
      }
    }
    return data.message;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
  }

  // --- Properties -----------------------------------------------------------

  async listProperties(): Promise<ChannexListResponse<ChannexPropertyAttributes>> {
    return this.request({ method: 'GET', url: '/properties' });
  }

  async getProperty(
    id: string,
  ): Promise<ChannexSingleResponse<ChannexPropertyAttributes>> {
    return this.request({ method: 'GET', url: `/properties/${id}` });
  }

  async createProperty(
    attributes: ChannexPropertyAttributes,
  ): Promise<ChannexSingleResponse<ChannexPropertyAttributes>> {
    return this.request({
      method: 'POST',
      url: '/properties',
      data: { property: attributes },
    });
  }

  // --- Room types -----------------------------------------------------------

  async listRoomTypes(
    propertyId: string,
  ): Promise<ChannexListResponse<ChannexRoomTypeAttributes>> {
    // TODO(verify-api): filter key is `filter[property_id]` on the Channex list API.
    return this.request({
      method: 'GET',
      url: '/room_types',
      params: { 'filter[property_id]': propertyId },
    });
  }

  async createRoomType(
    attributes: ChannexRoomTypeAttributes,
  ): Promise<ChannexSingleResponse<ChannexRoomTypeAttributes>> {
    return this.request({
      method: 'POST',
      url: '/room_types',
      data: { room_type: attributes },
    });
  }

  // --- Rate plans -----------------------------------------------------------

  async listRatePlans(
    propertyId: string,
  ): Promise<ChannexListResponse<ChannexRatePlanAttributes>> {
    return this.request({
      method: 'GET',
      url: '/rate_plans',
      params: { 'filter[property_id]': propertyId },
    });
  }

  async createRatePlan(
    attributes: ChannexRatePlanAttributes,
  ): Promise<ChannexSingleResponse<ChannexRatePlanAttributes>> {
    return this.request({
      method: 'POST',
      url: '/rate_plans',
      data: { rate_plan: attributes },
    });
  }

  // --- ARI push -------------------------------------------------------------

  /** Push inventory (availability counts) in batches. */
  async updateAvailability(
    values: ChannexAvailabilityValue[],
  ): Promise<{ sent: number }> {
    let sent = 0;
    for (const batch of this.chunk(values, ARI_BATCH_SIZE)) {
      // TODO(verify-api): Channex expects { values: [...] } on POST /availability.
      await this.request({
        method: 'POST',
        url: '/availability',
        data: { values: batch },
      });
      sent += batch.length;
    }
    return { sent };
  }

  /** Push rates and stay restrictions in batches. */
  async updateRestrictions(
    values: ChannexRestrictionValue[],
  ): Promise<{ sent: number }> {
    let sent = 0;
    for (const batch of this.chunk(values, ARI_BATCH_SIZE)) {
      // TODO(verify-api): Channex expects { values: [...] } on POST /restrictions.
      await this.request({
        method: 'POST',
        url: '/restrictions',
        data: { values: batch },
      });
      sent += batch.length;
    }
    return { sent };
  }

  // --- Booking revisions feed ----------------------------------------------

  /**
   * Pull the unacknowledged booking-revision feed for a property.
   * TODO(verify-api): endpoint path and the property filter key.
   */
  async getBookingRevisionsFeed(
    propertyId: string,
  ): Promise<ChannexListResponse<ChannexRevisionAttributes>> {
    return this.request({
      method: 'GET',
      url: '/booking_revisions/feed',
      params: { 'filter[property_id]': propertyId },
    });
  }

  /**
   * Acknowledge a processed revision so Channex stops returning it in the feed.
   * TODO(verify-api): Channex ack is POST /booking_revisions/:id/ack.
   */
  async ackBookingRevision(revisionId: string): Promise<void> {
    await this.request({
      method: 'POST',
      url: `/booking_revisions/${revisionId}/ack`,
    });
  }

  // --- Webhooks -------------------------------------------------------------

  /**
   * Register a webhook so Channex pushes booking events to PropertyOS.
   * TODO(verify-api): webhook resource shape and event names.
   */
  async createWebhook(attributes: {
    property_id: string;
    callback_url: string;
    event_mask?: string;
    is_active?: boolean;
    request_params?: Record<string, any>;
  }): Promise<ChannexSingleResponse> {
    return this.request({
      method: 'POST',
      url: '/webhooks',
      data: { webhook: attributes },
    });
  }

  // --- helpers --------------------------------------------------------------

  private chunk<T>(arr: T[], size: number): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
    return out;
  }
}
