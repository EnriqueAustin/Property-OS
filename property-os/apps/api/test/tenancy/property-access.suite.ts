import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { bearer, http } from '../support/http';
import type { RouteInfo } from '../support/routes';
import type { Role, Tenant } from '../support/tenant';
import { catalogue } from './property-routes.suite';
import { isPropertyRead } from './reads';
import { errorOf, send, tracesOf, World } from './world';

/** Written out rather than imported, so loosening a default role fails here. */
const ROLE_PERMISSIONS: Record<Exclude<Role, 'owner'>, RegExp> = {
  manager: /^(?!data:export$|settings:manage$)/,
  staff:
    /^(bookings|guests|frontdesk|housekeeping):|^(payments:(view|manage)|inventory:view|notifications:view)$/,
  housekeeping: /^(bookings:view|inventory:view|housekeeping:(view|manage))$/,
};

/** Open to every member of the property, whatever their role. */
const NO_PERMISSION_NEEDED = [
  'GET /api/properties/:propertyId',
  'GET /api/properties/:propertyId/dashboard',
  'GET /api/properties/:propertyId/my-permissions',
];

const isPropertyRoute = (r: RouteInfo) => r.params.includes('propertyId');

function pathIds(route: RouteInfo, tenant: Tenant): Record<string, string> {
  const known = catalogue[route.key]?.params?.(tenant) ?? {};
  return Object.fromEntries(
    route.params.map((name) => [name, known[name] ?? randomUUID()]),
  );
}

/** Rows a customer only sees as totals or settings, so no seeded text shows up. */
const WITHOUT_ROW_TEXT =
  /\/(settings|reports|alerts\/counts|stats|permissions-schema|variables|my-permissions|capability|summary|report|availability|performance|maintenance-summary|email-templates|data-retention|dashboard|alerts)\b/;

export function propertyAccessSuite(getWorld: () => World): void {
  it('refuses every property route of another customer, and to nobody signed in', async () => {
    const world = getWorld();
    const { a, b } = world;
    const before = await world.snapshot(b.propertyId);
    const wrong: string[] = [];
    for (const route of world.routes.filter(isPropertyRoute)) {
      const input = {
        propertyId: b.propertyId,
        params: pathIds(route, b),
        body: {},
      };
      const asA = await send(world, route.key, {
        ...input,
        token: a.users.owner.token,
      });
      if (asA.status !== 403 || errorOf(asA) !== 'No access to this property') {
        wrong.push(
          `${route.key} as another customer: ${asA.status} ${errorOf(asA)}`,
        );
      }
      const anonymous = await send(world, route.key, input);
      if (anonymous.status !== 401)
        wrong.push(`${route.key} signed out: ${anonymous.status}`);
    }
    expect(wrong).toEqual([]);
    expect(await world.snapshot(b.propertyId)).toEqual(before);
  });

  it('answers the same whether or not another customer has data', () => {
    const { readsAlone, readsBesideB, b } = getWorld();
    for (const [name, read] of Object.entries(readsBesideB)) {
      // Exports are audited, so the audit log grows with every pass over the reads.
      if (!name.endsWith('/audit-log')) {
        expect({ name, ...read }).toEqual({ name, ...readsAlone[name] });
      }
      const traces = tracesOf(b, read.text);
      const error = read.status === 200 ? '' : read.text;
      expect({ name, traces, error }).toEqual({ name, traces: [], error: '' });
    }
  });

  it('reads real rows, so an empty answer cannot pass for an isolated one', () => {
    const { readsAlone, a } = getWorld();
    const empty = Object.entries(readsAlone)
      .filter(([, read]) => tracesOf(a, read.text).length === 0)
      .map(([name]) => name)
      .filter((name) => !WITHOUT_ROW_TEXT.test(name));
    expect(empty).toEqual([]);
  });

  describe('staff roles', () => {
    it('every property route names a permission or is listed as open to all members', () => {
      const open = getWorld()
        .routes.filter((r) => isPropertyRoute(r) && r.permissions.length === 0)
        .map((r) => r.key);
      expect(open).toEqual(NO_PERMISSION_NEEDED);
    });

    it.each(['manager', 'staff', 'housekeeping'] as const)(
      '%s',
      async (role) => {
        const world = getWorld();
        const { a } = world;
        const { token } = a.users[role];
        const before = await world.snapshot(a.propertyId);
        const wrong: string[] = [];
        for (const route of world.routes.filter(isPropertyRoute)) {
          const allowed = route.permissions.every((p) =>
            ROLE_PERMISSIONS[role].test(p),
          );
          // An allowed write would change A's data; the denied ones are the point here.
          if (allowed && !isPropertyRead(route)) continue;
          const input = {
            propertyId: a.propertyId,
            params: pathIds(route, a),
            body: {},
            token,
          };
          const res = await send(world, route.key, input);
          if ((res.status === 403) === allowed)
            wrong.push(`${route.key}: ${res.status}`);
        }
        expect(wrong).toEqual([]);
        const after = await world.snapshot(a.propertyId);
        expect(after).toEqual(before);
      },
    );

    it('a deactivated member loses access at once', async () => {
      const { app, a } = getWorld();
      const members = app.get(DataSource).getRepository('PropertyUser');
      const setActive = (is_active: boolean) =>
        members.update({ id: a.ids.staffMembership }, { is_active });
      const read = () =>
        http(app)
          .get(`/api/properties/${a.propertyId}/bookings`)
          .set(bearer(a.users.staff.token));

      expect((await read()).status).toBe(200);
      await setActive(false);
      expect((await read()).status).toBe(403);
      await setActive(true);
    });
  });
}
