import { INestApplication } from '@nestjs/common';
import { bearer, http } from '../support/http';
import { RouteInfo } from '../support/routes';
import { day, Tenant } from '../support/tenant';

const P = '/api/properties/:propertyId';
const period = { startDate: day(-30), endDate: day(60) };
const year = { year: day(0).slice(0, 4) };

const QUERIES: Record<string, Record<string, string>[]> = {
  [`GET ${P}/availability`]: [period],
  [`GET ${P}/channels/reports/revenue`]: [period],
  [`GET ${P}/tourism-levy/report`]: [period],
  [`GET ${P}/tourism-levy/report/monthly`]: [year],
  [`GET ${P}/reports/year-over-year`]: [year],
};
const EXPORT_TYPES = [
  'occupancy',
  'revenue',
  'bookings-by-source',
  'financial-summary',
  'tax',
  'refunds',
  'outstanding-balances',
  'payment-methods',
];

function queriesFor({ key }: RouteInfo): Record<string, string>[] {
  if (QUERIES[key]) return QUERIES[key];
  if (key.includes('/reports/export/')) {
    const types = key.endsWith('/csv')
      ? EXPORT_TYPES.filter((t) => t !== 'refunds')
      : EXPORT_TYPES;
    return types.map((type) => ({ type, ...period }));
  }
  if (key.includes('/reports/')) return [period];
  return [{}];
}

export interface Read {
  status: number;
  /** Body with timestamps blanked, so two reads can be compared. */
  text: string;
}
export type Reads = Record<string, Read>;

/** Property-wide reads: the only id they take is the property itself. */
export const isPropertyRead = (r: RouteInfo) =>
  r.method === 'GET' && r.params.length === 1 && r.params[0] === 'propertyId';

export async function captureReads(
  app: INestApplication,
  routes: RouteInfo[],
  tenant: Tenant,
): Promise<Reads> {
  const reads: Reads = {};
  for (const route of routes.filter(isPropertyRead)) {
    for (const query of queriesFor(route)) {
      const res = await http(app)
        .get(route.path.replace(':propertyId', tenant.propertyId))
        .query(query)
        .set(bearer(tenant.users.owner.token))
        .buffer(true);
      const isPdf = String(res.headers['content-type']).includes('pdf');
      const text = isPdf ? `pdf ${res.headers['content-length']}` : res.text;
      const name = query.type ? `${route.key}?type=${query.type}` : route.key;
      reads[name] = {
        status: res.status,
        text: text.replace(/\d{4}-\d\d-\d\d[T ][\d:.]+Z?/g, '<time>'),
      };
    }
  }
  return reads;
}
