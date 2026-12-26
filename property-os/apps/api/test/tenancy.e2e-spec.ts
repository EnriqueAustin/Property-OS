import { describeWithDb } from './support/app';
import { accountRouteSuite } from './tenancy/account-routes.suite';
import { coverageSuite } from './tenancy/coverage.suite';
import { guestSessionSuite } from './tenancy/guest-session.suite';
import { propertyAccessSuite } from './tenancy/property-access.suite';
import { propertyRouteSuite } from './tenancy/property-routes.suite';
import { publicRouteSuite } from './tenancy/public-routes.suite';
import { createWorld, World } from './tenancy/world';

/**
 * Proves that one customer can neither read nor change another's data, by
 * driving the real API with two fully seeded customers. The route list comes
 * from the running application, so a new route fails the coverage suite until
 * it has a case or a stated reason not to need one.
 */
describeWithDb('Cross-tenant isolation', () => {
  let world: World;

  beforeAll(async () => {
    world = await createWorld();
  }, 90_000);

  afterAll(async () => {
    await world?.app.close();
  });

  describe('property access', () => propertyAccessSuite(() => world));
  describe('public pages', () => publicRouteSuite(() => world));
  describe('guest sessions', () => guestSessionSuite(() => world));
  describe('account and platform', () => accountRouteSuite(() => world));
  describe('property routes', () => propertyRouteSuite(() => world));
  describe('coverage', () => coverageSuite(() => world));
});
