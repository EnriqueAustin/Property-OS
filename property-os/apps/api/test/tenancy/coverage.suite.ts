import { listExpressRoutes, RouteInfo } from '../support/routes';
import { catalogue } from './property-routes.suite';
import { World } from './world';

/** Routes outside a property that take no record id and touch nobody else's data. */
const NOT_TENANT_SCOPED: Record<string, string> = {
  'GET /health': 'liveness only',
  'GET /api/billing/plans': 'public price list',
  'GET /api/features': 'which services the server is connected to',
  'GET /api/currencies': 'static list',
  'GET /api/currencies/convert': 'arithmetic on public rates',
  'GET /api/currencies/rates': 'public rates',
  'GET /api/webhooks/whatsapp':
    'handshake, echoes the challenge for a valid verify token',
  'GET /api/auth/google': 'redirect to the identity provider',
  'GET /api/auth/google/callback': 'identity provider response',
  'POST /api/auth/google/exchange': 'one-time code',
  'POST /api/auth/register': 'creates a new account',
  'POST /api/auth/login': 'credentials',
  'POST /api/auth/refresh': 'the caller holds the token',
  'POST /api/auth/logout': 'the caller holds the token',
  'POST /api/auth/forgot-password': 'emails the account owner',
  'POST /api/auth/reset-password': 'one-time token',
  'POST /api/auth/accept-invite': 'one-time token',
  'POST /api/auth/invitation': 'one-time token',
  'POST /api/auth/invitation/accept':
    'one-time token, sent to the signed-in user',
  'POST /api/auth/invitation/decline': 'one-time token',
  'POST /api/auth/verify-email': 'one-time token',
  'POST /api/auth/2fa/verify': 'signed challenge',
  'POST /api/auth/2fa/setup': 'signed-in user only',
  'POST /api/auth/2fa/enable': 'signed-in user only',
  'POST /api/auth/2fa/disable': 'signed-in user only',
  'POST /api/auth/change-password': 'signed-in user only',
  'POST /api/auth/resend-verification': 'signed-in user only',
  'POST /api/auth/impersonation/exit': "restores the caller's own cookie",
};

/** Bodies without a DTO, whose ids cannot be discovered, and what covers them. */
const UNTYPED_BODIES: Record<string, string> = {
  'POST /api/billing/payfast/itn': 'public pages: provider callbacks',
  'POST /api/channels/channex/webhook': 'public pages: provider callbacks',
  'POST /api/payments/payfast/itn': 'public pages: provider callbacks',
  'POST /api/webhooks/whatsapp': 'public pages: provider callbacks',
  'POST /api/properties/:propertyId/channels/:channelId/channex/provision-property':
    'account and platform: Channex link test',
};

/** Fields named like ids that hold another service's identifier, never one of ours. */
const PROVIDER_IDS = [
  'externalListingId',
  'externalRoomId',
  'google_analytics_id',
  'payfastMerchantId',
];

const takesRecordId = (r: RouteInfo) =>
  r.params.some((p) => p !== 'propertyId') || r.idFields.length > 0;

/** Runs last: it judges what the other suites actually requested. */
export function coverageSuite(getWorld: () => World): void {
  it('sees every route Express answers', () => {
    const { app, routes } = getWorld();
    expect(routes.map((r) => r.key)).toEqual(listExpressRoutes(app));
  });

  it('every property route that writes or takes a record id is in the catalogue', () => {
    const { routes } = getWorld();
    const property = routes.filter((r) => r.params.includes('propertyId'));
    const needed = property.filter(
      (r) => takesRecordId(r) || r.method !== 'GET',
    );
    expect(needed.map((r) => r.key).filter((key) => !catalogue[key])).toEqual(
      [],
    );
    const known = new Set(property.map((r) => r.key));
    expect(Object.keys(catalogue).filter((key) => !known.has(key))).toEqual([]);
  });

  it('every id a property route accepts in its body or query has a foreign-id case', () => {
    const missing = getWorld()
      .routes.filter((r) => catalogue[r.key])
      .flatMap((r) =>
        r.idFields
          .filter((f) => !PROVIDER_IDS.includes(f))
          .filter((f) => !catalogue[r.key].ids?.[f])
          .map((f) => `${r.key} ${f}`),
      );
    expect(missing).toEqual([]);
  });

  it('every record id in a property route path has a foreign-id case', () => {
    const { routes, a } = getWorld();
    const missing = routes
      .filter((r) => catalogue[r.key])
      .flatMap((r) => {
        const given = Object.keys(catalogue[r.key].params?.(a) ?? {});
        return r.params
          .filter((p) => p !== 'propertyId' && !given.includes(p))
          .map((p) => `${r.key} ${p}`);
      });
    expect(missing).toEqual([]);
  });

  it('every body without a DTO is accounted for', () => {
    const untyped = getWorld()
      .routes.filter((r) => r.untypedBody.length > 0)
      .map((r) => r.key);
    expect(untyped.sort()).toEqual(Object.keys(UNTYPED_BODIES).sort());
  });

  it('every property route names the property in its path guard', () => {
    const unguarded = getWorld()
      .routes.filter(
        (r) =>
          r.params.includes('propertyId') &&
          !r.guards.includes('PropertyGuard'),
      )
      .map((r) => r.key);
    expect(unguarded).toEqual([]);
  });

  it('every other route was exercised or is listed as not tenant-scoped', () => {
    const { routes, hits } = getWorld();
    const others = routes.filter((r) => !r.params.includes('propertyId'));
    const unaccounted = others.filter(
      (r) => !hits.has(r.key) && !NOT_TENANT_SCOPED[r.key],
    );
    expect(unaccounted.map((r) => r.key)).toEqual([]);
    const known = new Set(others.map((r) => r.key));
    expect(
      Object.keys(NOT_TENANT_SCOPED).filter((key) => !known.has(key)),
    ).toEqual([]);
    expect(
      others.filter((r) => NOT_TENANT_SCOPED[r.key] && takesRecordId(r)),
    ).toEqual([]);
  });
}
