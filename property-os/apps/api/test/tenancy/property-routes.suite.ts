import { randomUUID } from 'crypto';
import type { Response } from 'supertest';
import { fakeStorage } from '../support/app';
import type { Tenant } from '../support/tenant';
import { bookingRoutes } from './catalogue-bookings';
import { enquiryRoutes } from './catalogue-enquiries';
import { inventoryRoutes } from './catalogue-inventory';
import { moneyRoutes } from './catalogue-money';
import { operationsRoutes } from './catalogue-operations';
import { Catalogue, Denial, RouteSpec } from './types';
import { errorOf, expectNoTraceOf, RequestInput, send, World } from './world';

export const catalogue: Catalogue = {
  ...bookingRoutes,
  ...enquiryRoutes,
  ...moneyRoutes,
  ...operationsRoutes,
  ...inventoryRoutes,
};

const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(value);
const strangerFor = (value: string) =>
  isUuid(value) ? randomUUID() : `unknown-${randomUUID()}`;

function withField(
  source: Record<string, unknown>,
  field: string,
  value: string,
): Record<string, unknown> {
  const [head, nested] = field.split('.');
  const current = source[head];
  if (nested)
    return {
      ...source,
      [head]: [{ ...(current as object[])[0], [nested]: value }],
    };
  return { ...source, [head]: Array.isArray(current) ? [value] : value };
}

function inputFor(world: World, spec: RouteSpec): RequestInput {
  const { a } = world;
  return {
    propertyId: a.propertyId,
    token: a.users.owner.token,
    params: spec.params?.(a),
    query: spec.query?.(a),
    body: spec.body?.(a),
    upload: spec.upload,
  };
}

function expectDenied(
  res: Response,
  denial: Partial<Denial>,
  b: Tenant,
  sent: unknown,
): void {
  const message = errorOf(res);
  expect({ status: res.status, message }).toEqual({
    status: denial.status ?? 404,
    message: denial.message
      ? expect.stringMatching(denial.message)
      : expect.any(String),
  });
  expectNoTraceOf(b, res, sent);
}

/** B's record and one that never existed must be indistinguishable from outside. */
async function expectSameAnswerForBothIds(
  world: World,
  key: string,
  denial: Partial<Denial>,
  foreignId: string,
  build: (id: string) => RequestInput,
): Promise<void> {
  const foreign = build(foreignId);
  const foreignRes = await send(world, key, foreign);
  expectDenied(foreignRes, denial, world.b, foreign);
  const strangerId = strangerFor(foreignId);
  const strangerRes = await send(world, key, build(strangerId));
  const answer = (res: Response, id: string) => [
    res.status,
    errorOf(res).replaceAll(id, '<id>'),
  ];
  expect(answer(foreignRes, foreignId)).toEqual(
    answer(strangerRes, strangerId),
  );
}

async function attackPathIds(
  world: World,
  key: string,
  spec: RouteSpec,
): Promise<void> {
  const own = spec.params?.(world.a) ?? {};
  const theirs = spec.params?.(world.b) ?? {};
  for (const name of Object.keys(own).filter((n) => own[n] !== theirs[n])) {
    await expectSameAnswerForBothIds(
      world,
      key,
      spec.denied ?? {},
      theirs[name],
      (id) => ({
        ...inputFor(world, spec),
        params: { ...own, [name]: id },
      }),
    );
  }
}

/** Every path id at once, for handlers that check a child only against its parent. */
async function attackWholePath(
  world: World,
  key: string,
  spec: RouteSpec,
): Promise<void> {
  const theirs = spec.params?.(world.b) ?? {};
  if (Object.keys(theirs).length < 2) return;
  const input = { ...inputFor(world, spec), params: theirs };
  expectDenied(
    await send(world, key, input),
    spec.denied ?? {},
    world.b,
    input,
  );
}

async function attackSuppliedIds(
  world: World,
  key: string,
  spec: RouteSpec,
): Promise<void> {
  for (const [field, rule] of Object.entries(spec.ids ?? {})) {
    const build = (id: string): RequestInput => {
      const input = inputFor(world, spec);
      if (key.startsWith('GET ')) {
        return { ...input, query: { ...input.query, [field]: id } };
      }
      const body = rule.body?.(world.a) ?? input.body ?? {};
      return { ...input, body: withField(body, field, id) };
    };
    const foreignId = rule.value(world.b);
    if (rule.ignored) {
      const res = await send(world, key, build(foreignId));
      expect(res.status).toBeLessThan(300);
      expectNoTraceOf(world.b, res);
    } else {
      await expectSameAnswerForBothIds(world, key, rule, foreignId, build);
    }
  }
}

export function propertyRouteSuite(getWorld: () => World): void {
  describe('a record id of another property is never accepted', () => {
    beforeEach(() => fakeStorage.delete.mockClear());

    it.each(Object.keys(catalogue))('%s', async (key) => {
      const world = getWorld();
      const { b } = world;
      const spec = catalogue[key];
      const before = await world.snapshot(b.propertyId);

      await attackPathIds(world, key, spec);
      await attackWholePath(world, key, spec);
      await attackSuppliedIds(world, key, spec);
      expect(await world.snapshot(b.propertyId)).toEqual(before);
      expect(fakeStorage.delete).not.toHaveBeenCalled();

      const control = await send(world, key, inputFor(world, spec));
      if (spec.control) {
        expectDenied(control, spec.control, b, '');
      } else if (control.status >= 300) {
        throw new Error(
          `control request failed: ${control.status} ${errorOf(control)}`,
        );
      }
      expectNoTraceOf(b, control);
      expect(await world.snapshot(b.propertyId)).toEqual(before);
    });
  });
}
