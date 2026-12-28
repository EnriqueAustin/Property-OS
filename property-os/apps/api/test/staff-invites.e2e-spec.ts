import { INestApplication } from '@nestjs/common';
import { randomBytes, randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { EmailProvider } from '../src/modules/notifications/providers/email.provider';
import { createE2eApp, describeWithDb } from './support/app';
import { bearer, http } from './support/http';
import { registerUser } from './support/tenant';

type Json = Record<string, any>;
type House = Awaited<ReturnType<typeof openHouse>>;

const send = jest.fn();
let app: INestApplication;
let db: DataSource;

const insert = (entity: string, values: Json) =>
  db.getRepository(entity).save({ ...values }) as Promise<Json>;

async function openHouse(name = 'House') {
  const slug = `inv-${randomBytes(5).toString('hex')}`;
  const owner = await registerUser(app, slug);
  await db
    .getRepository('Subscription')
    .upsert({ user_id: owner.id, plan_code: 'business', status: 'active' }, [
      'user_id',
    ]);
  const property = await insert('Property', {
    name: `${slug} ${name}`,
    slug,
    property_type: 'guesthouse',
    is_active: true,
  });
  await insert('PropertyUser', {
    property_id: property.id,
    user_id: owner.id,
    role: 'owner',
  });
  return { owner, id: property.id as string, name: property.name as string };
}

const newEmail = () => `person-${randomUUID().slice(0, 8)}@example.com`;

const invite = (house: House, email: string, more: Json = {}) =>
  http(app)
    .post(`/api/properties/${house.id}/staff`)
    .set(bearer(house.owner.token))
    .send({
      email,
      first_name: 'Typed',
      last_name: 'Name',
      role: 'staff',
      ...more,
    });

const staffOf = async (house: House): Promise<Json[]> =>
  (
    await http(app)
      .get(`/api/properties/${house.id}/staff`)
      .set(bearer(house.owner.token))
      .expect(200)
  ).body.data;

const post = (path: string, body: Json, token?: string) => {
  const req = http(app).post(`/api${path}`).send(body);
  return token ? req.set(bearer(token)) : req;
};
const describeLink = (token: string) => post('/auth/invitation', { token });
const accept = (token: string, as: string) =>
  post('/auth/invitation/accept', { token }, as);
const setPassword = (token: string, password = 'Password1') =>
  post('/auth/accept-invite', { token, password });
const resend = (house: House, id: string) =>
  post(
    `/properties/${house.id}/staff/${id}/resend-invite`,
    {},
    house.owner.token,
  );

const lastEmail = () => send.mock.calls.at(-1)![0] as Json;
const lastLink = () =>
  /accept-invite\?token=([0-9a-f]{64})/.exec(lastEmail().html)![1];

const seesProperty = async (token: string, house: House) => {
  const list = await http(app).get('/api/properties').set(bearer(token));
  const direct = await http(app)
    .get(`/api/properties/${house.id}`)
    .set(bearer(token));
  return [
    (list.body.data as Json[]).some((p) => p.id === house.id),
    direct.status,
  ];
};

describeWithDb('Staff invitations', () => {
  let house: House;

  beforeAll(async () => {
    app = await createE2eApp([[EmailProvider, { send, sendNow: send }]]);
    db = app.get(DataSource);
    house = await openHouse();
  });
  beforeEach(() => send.mockReset().mockResolvedValue({ success: true }));
  afterAll(() => app?.close());

  it('lets an existing account in only after they accept', async () => {
    const person = await registerUser(app, 'existing');
    const invited = await invite(house, person.email).expect(201);
    const { id, emailSent } = invited.body.data;
    expect(emailSent).toBe(true);
    expect(await seesProperty(person.token, house)).toEqual([false, 403]);
    const link = lastLink();
    expect(JSON.stringify(invited.body)).not.toContain(link);

    const toggled = await http(app)
      .patch(`/api/properties/${house.id}/staff/${id}/toggle-active`)
      .set(bearer(house.owner.token));
    expect(toggled.status).toBe(409);
    await expect(
      db.query(`UPDATE property_users SET is_active = true WHERE id = $1`, [
        id,
      ]),
    ).rejects.toThrow('chk_property_users_accepted');

    const shown = (await describeLink(link).expect(200)).body.data;
    expect(shown).toEqual({
      propertyName: house.name,
      email: person.email,
      role: 'staff',
      needsPassword: false,
    });
    await setPassword(link, 'Another1Password').expect(409);
    await accept(link, person.token).expect(201);
    expect(await seesProperty(person.token, house)).toEqual([true, 200]);
    const row = (await staffOf(house)).find((m) => m.id === id);
    expect(row).toMatchObject({
      pending: false,
      is_active: true,
      first_name: 'existing',
    });

    await accept(link, person.token).expect(404);
    await describeLink(link).expect(404);
  });

  it('refuses a different account, a signed-out visitor and a guessed link', async () => {
    const person = await registerUser(app, 'wanted');
    const other = await registerUser(app, 'other');
    await invite(house, person.email).expect(201);
    const link = lastLink();
    await accept(link, other.token).expect(403);
    await post('/auth/invitation/accept', { token: link }).expect(401);
    await accept(randomBytes(32).toString('hex'), person.token).expect(404);
    expect(await seesProperty(other.token, house)).toEqual([false, 403]);
    await accept(link, person.token).expect(201);
  });

  it('lets a new person join by choosing a password', async () => {
    const email = newEmail();
    await invite(house, email, { phone: '0821112222' }).expect(201);
    const link = lastLink();
    expect((await describeLink(link)).body.data.needsPassword).toBe(true);
    const joined = await setPassword(link).expect(201);
    const token = joined.body.data.tokens.accessToken;
    expect(joined.body.data.propertyId).toBe(house.id);
    expect(await seesProperty(token, house)).toEqual([true, 200]);
    const row = (await staffOf(house)).find((m) => m.email === email);
    expect(row).toMatchObject({ first_name: 'Typed', phone: '0821112222' });
    await setPassword(link, 'Different1').expect(404);
    await post('/auth/login', { email, password: 'Password1' }).expect(201);
  });

  it('uses a link once, even for simultaneous requests', async () => {
    await invite(house, newEmail()).expect(201);
    const link = lastLink();
    const statuses = (
      await Promise.all([1, 2, 3].map(() => setPassword(link)))
    ).map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s >= 500)).toHaveLength(0);
  });

  it('two properties can invite the same new person', async () => {
    const second = await openHouse('Second');
    const email = newEmail();
    const both = await Promise.all([
      invite(house, email, { first_name: 'Thandi', phone: '0820000001' }),
      invite(second, email, { first_name: 'T.' }),
    ]);
    expect(both.map((r) => r.status)).toEqual([201, 201]);
    const linkFor = (name: string) => {
      const mail = send.mock.calls.find(([m]) => m.subject.includes(name))![0];
      return /token=([0-9a-f]{64})/.exec(mail.html)![1];
    };
    const names = async (h: House) =>
      (await staffOf(h)).find((m) => m.email === email)!.first_name;
    expect([await names(house), await names(second)]).toEqual(['Thandi', 'T.']);

    const joined = await setPassword(linkFor(second.name)).expect(201);
    const token = joined.body.data.tokens.accessToken;
    expect(await seesProperty(token, second)).toEqual([true, 200]);
    expect(await seesProperty(token, house)).toEqual([false, 403]);
    const seen = (await staffOf(second)).find((m) => m.email === email);
    expect(seen!.phone).toBeNull();

    await setPassword(linkFor(house.name), 'Hijack1234').expect(409);
    await accept(linkFor(house.name), token).expect(201);
    expect(await seesProperty(token, house)).toEqual([true, 200]);
  });

  it('an expired link stops working and a resent one replaces it', async () => {
    const person = await registerUser(app, 'late');
    const { id } = (await invite(house, person.email).expect(201)).body.data;
    const first = lastLink();
    await db.query(
      `UPDATE property_users SET invite_expires_at = now() - interval '1 minute' WHERE id = $1`,
      [id],
    );
    for (const res of [
      await describeLink(first),
      await accept(first, person.token),
    ]) {
      expect([res.status, res.body.error.message]).toEqual([
        400,
        'This invitation has expired. Ask the property to send a new one.',
      ]);
    }

    await resend(house, id).expect(201);
    const second = lastLink();
    expect(second).not.toBe(first);
    await accept(first, person.token).expect(404);
    await accept(second, person.token).expect(201);
    await resend(house, id).expect(409);
  });

  it('says when the email did not go out, and never hands over the link', async () => {
    send.mockResolvedValue({ success: false, error: 'not configured' });
    const invited = await invite(house, newEmail()).expect(201);
    expect(invited.body.data.emailSent).toBe(false);
    expect(JSON.stringify(invited.body)).not.toContain(lastLink());
    send.mockRejectedValue(new Error('offline'));
    const again = await resend(house, invited.body.data.id).expect(201);
    expect(again.body.data.emailSent).toBe(false);
    expect(JSON.stringify(again.body)).not.toMatch(/token/i);
    await invite(house, invited.body.data.email).expect(409);
  });

  it('forgets a new person whose invitation is declined or cancelled', async () => {
    const emails = [newEmail(), newEmail()];
    await invite(house, emails[0]).expect(201);
    await post('/auth/invitation/decline', { token: lastLink() }).expect(201);
    const { id } = (await invite(house, emails[1]).expect(201)).body.data;
    const cancelled = lastLink();
    await http(app)
      .delete(`/api/properties/${house.id}/staff/${id}`)
      .set(bearer(house.owner.token))
      .expect(200);
    await setPassword(cancelled).expect(404);
    const left = await db.query(
      `SELECT email FROM users WHERE email = ANY($1)`,
      [emails],
    );
    expect(left).toEqual([]);

    const person = await registerUser(app, 'keeps');
    await invite(house, person.email).expect(201);
    await post('/auth/invitation/decline', { token: lastLink() }).expect(201);
    expect(await seesProperty(person.token, house)).toEqual([false, 403]);
  });

  it('an owner who has not accepted does not count as an owner yet', async () => {
    const own = await openHouse('Solo');
    await invite(own, newEmail(), { role: 'owner' }).expect(201);
    const mine = (await staffOf(own)).find((m) => !m.pending)!;
    const res = await http(app)
      .delete(`/api/properties/${own.id}/staff/${mine.id}`)
      .set(bearer(own.owner.token));
    expect(res.status).toBe(403);
  });

  it('only an owner may resend an invitation for a manager', async () => {
    const manager = await registerUser(app, 'manager');
    await insert('PropertyUser', {
      property_id: house.id,
      user_id: manager.id,
      role: 'manager',
    });
    const { id } = (await invite(house, newEmail(), { role: 'manager' })).body
      .data;
    const path = `/properties/${house.id}/staff/${id}/resend-invite`;
    await post(path, {}, manager.token).expect(403);
    await resend(house, id).expect(201);
  });

  it('shows names as plain text in the email', async () => {
    const odd = await openHouse('<b>Inn</b>');
    await invite(odd, newEmail(), { first_name: '<a href="x">Hi' }).expect(201);
    expect(lastEmail().html).toContain('&lt;b&gt;Inn&lt;/b&gt;');
    expect(lastEmail().html).not.toMatch(/<b>Inn|<a href="x"/);
  });
});
