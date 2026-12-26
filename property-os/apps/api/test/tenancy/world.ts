import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { Response } from 'supertest';
import { DataSource } from 'typeorm';
import { AccountingProviderRegistry } from '../../src/modules/accounting/providers/accounting-provider.registry';
import { ChannexClient } from '../../src/modules/channels/channex/channex.client';
import { createE2eApp } from '../support/app';
import { bearer, http } from '../support/http';
import { listRoutes, RouteInfo } from '../support/routes';
import { createSnapshotter, Snapshot } from '../support/snapshot';
import { seedTenant, Tenant } from '../support/tenant';
import { captureReads, Reads } from './reads';

/** Channex answers for ANY property id: one API key is shared by every customer. */
export const channexClient = {
  isConfigured: () => true,
  getProperty: jest.fn((id: string) => Promise.resolve({ data: { id } })),
  createProperty: jest.fn(() =>
    Promise.resolve({ data: { id: randomUUID() } }),
  ),
  createRoomType: jest.fn(() =>
    Promise.resolve({ data: { id: randomUUID() } }),
  ),
  createRatePlan: jest.fn(() =>
    Promise.resolve({ data: { id: randomUUID() } }),
  ),
  updateAvailability: jest.fn(() => Promise.resolve({ sent: 0 })),
  updateRestrictions: jest.fn(() => Promise.resolve({ sent: 0 })),
  getBookingRevisionsFeed: jest.fn(() => Promise.resolve({ data: [] })),
  ackBookingRevision: jest.fn(() => Promise.resolve()),
};

const accountingProvider = {
  getAuthUrl: () => 'https://accounting.invalid/authorise',
  getAccounts: () => Promise.resolve([]),
  upsertContact: () => Promise.resolve({ provider_ref: 'contact' }),
  createInvoice: () => Promise.resolve({ provider_ref: 'invoice' }),
  recordPayment: () => Promise.resolve({ provider_ref: 'payment' }),
};

/** `a` is the customer making requests, `b` the one whose data must stay out of reach. */
export interface World {
  app: INestApplication;
  routes: RouteInfo[];
  a: Tenant;
  b: Tenant;
  /** A's own reads before and after B existed. */
  readsAlone: Reads;
  readsBesideB: Reads;
  snapshot: (propertyId: string) => Promise<Snapshot>;
  /** Routes that have answered a request since setup finished. */
  hits: Set<string>;
}

export async function createWorld(): Promise<World> {
  const app = await createE2eApp([
    [ChannexClient, channexClient],
    [AccountingProviderRegistry, { getOrThrow: () => accountingProvider }],
  ]);
  const routes = listRoutes(app);
  const snapshot = await createSnapshotter(app.get(DataSource));

  const a = await seedTenant(app, 'Alpha');
  // The first pass creates default settings rows, so only the second is stable.
  await captureReads(app, routes, a);
  const readsAlone = await captureReads(app, routes, a);
  const b = await seedTenant(app, 'Bravo');
  const readsBesideB = await captureReads(app, routes, a);

  return {
    app,
    routes,
    a,
    b,
    readsAlone,
    readsBesideB,
    snapshot,
    hits: new Set(),
  };
}

export interface RequestInput {
  propertyId?: string;
  params?: Record<string, string>;
  query?: Record<string, string>;
  body?: Record<string, unknown>;
  token?: string;
  upload?: boolean;
}

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

export async function send(
  world: World,
  key: string,
  input: RequestInput,
): Promise<Response> {
  const [method, path] = key.split(' ');
  const values: Record<string, string> = { ...input.params };
  if (input.propertyId) values.propertyId = input.propertyId;
  const url = path.replace(/:(\w+)/g, (_, name: string) => {
    if (!values[name]) throw new Error(`${key}: no value for :${name}`);
    return encodeURIComponent(values[name]);
  });
  world.hits.add(key);
  const verb = method.toLowerCase() as
    | 'get'
    | 'post'
    | 'patch'
    | 'put'
    | 'delete';
  const req = http(world.app)
    [verb](url)
    .query(input.query ?? {});
  if (input.token) void req.set(bearer(input.token));
  if (input.upload)
    return req.attach('files', PNG, {
      filename: 'a.png',
      contentType: 'image/png',
    });
  return input.body ? req.send(input.body) : req;
}

export const errorOf = (res: Response): string =>
  (res.body as { error?: { message?: string } }).error?.message ?? res.text;

/** Every value in the text that could only have come from this tenant's records. */
export function tracesOf(tenant: Tenant, text: string): string[] {
  const haystack = text.toLowerCase();
  return [
    tenant.marker,
    tenant.propertyId,
    ...Object.values(tenant.ids),
  ].filter((value) => haystack.includes(value.toLowerCase()));
}

/** `sent` is the request: an id the caller supplied may be echoed back to them. */
export function expectNoTraceOf(
  tenant: Tenant,
  res: Response,
  sent: unknown = '',
): void {
  const known = tracesOf(tenant, JSON.stringify(sent));
  expect(
    tracesOf(tenant, res.text ?? '').filter((v) => !known.includes(v)),
  ).toEqual([]);
}
