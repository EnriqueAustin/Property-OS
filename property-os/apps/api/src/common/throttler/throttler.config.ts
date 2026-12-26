import { ThrottlerModuleOptions } from '@nestjs/throttler';

const isDev = process.env.NODE_ENV !== 'production';

/**
 * One global bucket. Tighter limits are set per route with
 * `@Throttle({ default: { ttl, limit } })`, e.g. 5/min on auth, 30/min on the
 * public booking endpoints, 10/min on reports. Counters are kept per route and
 * per client IP.
 *
 * Do not add named throttlers here. With @nestjs/throttler v6 every throttler
 * listed in forRoot applies to EVERY route. An earlier `auth` bucket of 5/min
 * therefore capped the whole API, including the dashboard and the PayFast ITN
 * webhook, at 5 requests/min per route per IP in production. A bucket meant
 * for one group of routes belongs on those routes via @Throttle.
 */
export const throttlerConfig: ThrottlerModuleOptions = {
  throttlers: [{ name: 'default', ttl: 60000, limit: isDev ? 600 : 120 }],
};
