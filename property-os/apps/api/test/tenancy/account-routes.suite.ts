import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import {
  errorOf,
  expectNoTraceOf,
  RequestInput,
  send,
  tracesOf,
  World,
} from './world';

const RULE = {
  name: 'Portfolio rule',
  rule_type: 'weekend',
  modifier_percent: 3,
};

export function accountRouteSuite(getWorld: () => World): void {
  it.each([
    'GET /api/properties',
    'GET /api/properties/portfolio/overview',
    'GET /api/pricing/all',
    'GET /api/auth/me',
    'GET /api/auth/profile',
  ])('%s covers only the signed-in customer', async (key) => {
    const world = getWorld();
    const { a, b } = world;
    const res = await send(world, key, { token: a.users.owner.token });
    expect(res.status).toBe(200);
    expect(tracesOf(a, res.text)).not.toEqual([]);
    expectNoTraceOf(b, res);
  });

  it.each([
    ['GET /api/billing/subscription', undefined],
    ['POST /api/billing/checkout', { planCode: 'starter' }],
    ['POST /api/billing/cancel', {}],
    [
      'POST /api/properties',
      { name: 'Second lodge', property_type: 'guesthouse' },
    ],
  ] as [string, Record<string, unknown> | undefined][])(
    "%s leaves the other customer's account alone",
    async (key, body) => {
      const world = getWorld();
      const { a, b } = world;
      const before = await world.snapshot(b.propertyId);
      expect((await send(world, key, { body })).status).toBe(401);
      const res = await send(world, key, { body, token: a.users.owner.token });
      expectNoTraceOf(b, res);
      expect(await world.snapshot(b.propertyId)).toEqual(before);
    },
  );

  it('bulk pricing reaches only properties whose prices the caller manages', async () => {
    const world = getWorld();
    const { a, b } = world;
    const key = 'POST /api/pricing/bulk';
    const body = { ...RULE, property_ids: [a.propertyId, b.propertyId] };
    const before = await world.snapshot(b.propertyId);

    const asOwner = await send(world, key, {
      body,
      token: a.users.owner.token,
    });
    expect(asOwner.status).toBe(201);
    const created = (asOwner.body as { data: { property_id: string }[] }).data;
    expect(created.map((r) => r.property_id)).toEqual([a.propertyId]);
    expect(await world.snapshot(b.propertyId)).toEqual(before);

    const rules = world.app.get(DataSource).getRepository('PricingRule');
    const count = await rules.countBy({ property_id: a.propertyId });
    await send(world, key, { body, token: a.users.staff.token });
    expect(await rules.countBy({ property_id: a.propertyId })).toBe(count);
  });

  it('platform admin routes refuse customers and strangers', async () => {
    const world = getWorld();
    const { a, b } = world;
    const admin = world.routes.filter((r) => r.path.startsWith('/api/admin'));
    expect(admin.length).toBeGreaterThan(0);
    expect(
      admin.filter((r) => !r.guards.includes('PlatformAdminGuard')),
    ).toEqual([]);

    const before = await world.snapshot(b.propertyId);
    for (const { key } of admin) {
      const input: RequestInput = {
        params: { userId: b.users.owner.id },
        body: key.startsWith('POST') ? { reason: 'curiosity' } : undefined,
      };
      const asOwner = await send(world, key, {
        ...input,
        token: a.users.owner.token,
      });
      expect({ key, status: asOwner.status }).toEqual({ key, status: 403 });
      expectNoTraceOf(b, asOwner, input);
      expect((await send(world, key, input)).status).toBe(401);
    }
    const start = 'POST /api/auth/impersonation/start';
    const body = { token: b.users.owner.token };
    expect(
      (await send(world, start, { body, token: a.users.owner.token })).status,
    ).toBe(403);
    expect(await world.snapshot(b.propertyId)).toEqual(before);
  });

  describe('a manager cannot hand out more access than they have', () => {
    const invite = 'POST /api/properties/:propertyId/staff';
    const changeRole =
      'PATCH /api/properties/:propertyId/staff/:membershipId/role';
    const changePermissions =
      'PATCH /api/properties/:propertyId/staff/:membershipId/permissions';
    const permissions = ['bookings:view', 'settings:manage', 'data:export'];
    const person = { first_name: 'New', last_name: 'Member', role: 'staff' };

    const sendAs = (
      role: 'owner' | 'manager',
      key: string,
      input: RequestInput,
    ) => {
      const world = getWorld();
      const { propertyId, users } = world.a;
      return send(world, key, {
        ...input,
        propertyId,
        token: users[role].token,
      });
    };

    it('when inviting, changing a role or editing permissions', async () => {
      const { a } = getWorld();
      const params = { membershipId: a.ids.staffMembership };
      const attempts: [string, RequestInput][] = [
        [
          invite,
          {
            body: {
              ...person,
              email: `extra-${a.slug}@example.com`,
              permissions,
            },
          },
        ],
        [changeRole, { params, body: { role: 'staff', permissions } }],
        [changePermissions, { params, body: { permissions } }],
      ];
      for (const [key, input] of attempts) {
        const res = await sendAs('manager', key, input);
        expect([key, res.status, errorOf(res)]).toEqual([
          key,
          403,
          'Cannot grant permissions you do not have',
        ]);
      }
    });

    it('nor through the defaults of a role broader than their own access', async () => {
      const { a } = getWorld();
      const params = { membershipId: a.ids.managerMembership };
      const limited = {
        permissions: ['staff:view', 'staff:manage', 'bookings:view'],
      };
      expect(
        (await sendAs('owner', changePermissions, { params, body: limited }))
          .status,
      ).toBe(200);

      const target = { membershipId: a.ids.staffMembership };
      const attempts: [string, RequestInput][] = [
        [invite, { body: { ...person, email: `wide-${a.slug}@example.com` } }],
        [changePermissions, { params: target, body: { permissions: [] } }],
      ];
      for (const [key, input] of attempts) {
        expect([key, (await sendAs('manager', key, input)).status]).toEqual([
          key,
          403,
        ]);
      }
      const restored = { params, body: { permissions: [] } };
      expect((await sendAs('owner', changePermissions, restored)).status).toBe(
        200,
      );
    });
  });

  it("keeps another customer's user private when they are invited by email", async () => {
    const world = getWorld();
    const { app, a, b } = world;
    const { token } = a.users.owner;
    const { id, email } = b.users.staff;
    const db = app.get(DataSource);
    await db
      .getRepository('User')
      .update({ id }, { phone: '+27831112222', last_login_at: new Date() });
    const invite = (address: string) =>
      send(world, 'POST /api/properties/:propertyId/staff', {
        propertyId: a.propertyId,
        token,
        body: {
          email: address,
          first_name: 'Typed',
          last_name: 'Name',
          phone: '0820001111',
          role: 'housekeeping',
        },
      });

    type Member = { id: string; email: string; user_id: string | null };
    const shapeOf = (member: object, address: string) =>
      JSON.stringify(member)
        .replaceAll(address, '<email>')
        .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<id>')
        .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '<time>');
    const listed = async (propertyId: string, viewer: string) => {
      const res = await send(world, 'GET /api/properties/:propertyId/staff', {
        propertyId,
        token: viewer,
      });
      return (res.body as { data: Member[] }).data;
    };

    const stranger = `nobody-${a.slug}@example.com`;
    const seen: string[][] = [];
    for (const address of [email, stranger]) {
      const res = await invite(address);
      expect(res.status).toBe(201);
      const created = (res.body as { data: Member }).data;
      const row = (await listed(a.propertyId, token)).find(
        (m) => m.email === address,
      );
      expect(row).toMatchObject({
        user_id: null,
        pending: true,
        is_active: false,
        first_name: 'Typed',
        last_name: 'Name',
        phone: null,
        last_login_at: null,
      });
      expectNoTraceOf(b, res, address);
      seen.push([shapeOf(created, address), shapeOf(row as object, address)]);
    }
    expect(seen[0]).toEqual(seen[1]);

    const theirs = (await listed(b.propertyId, b.users.owner.token)).find(
      (m) => m.user_id === id,
    );
    expect(theirs).toMatchObject({
      phone: '+27831112222',
      last_login_at: expect.any(String),
    });
    await db
      .getRepository('PropertyUser')
      .delete({ user_id: id, property_id: a.propertyId });
  });

  it("links a Channex property only if no other customer's channel already uses it", async () => {
    const world = getWorld();
    const { a, b } = world;
    const channels = world.app.get(DataSource).getRepository('Channel');
    const idOf = async (id: string) =>
      (await channels.findOneByOrFail({ id })).channex_property_id;
    const theirs = (await idOf(b.ids.channexChannel)) as string;
    const mine = (await idOf(a.ids.channexChannel)) as string;
    const link = (channexPropertyId: string) =>
      send(
        world,
        'POST /api/properties/:propertyId/channels/:channelId/channex/provision-property',
        {
          propertyId: a.propertyId,
          params: { channelId: a.ids.channexChannel },
          body: { channexPropertyId },
          token: a.users.owner.token,
        },
      );

    for (const id of [theirs, theirs.toUpperCase(), `../${theirs}`]) {
      const res = await link(id);
      expect([res.status, errorOf(res)]).toEqual([
        404,
        'Channex property not found',
      ]);
    }
    expect(await idOf(a.ids.channexChannel)).toBe(mine);
    expect((await link(randomUUID())).status).toBe(201);
  });
}
