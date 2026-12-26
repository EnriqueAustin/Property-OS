import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { GuestSessionGuard, guestSessionOf } from './guest-session.guard';

const SECRET = 'test-guest-secret';

function contextWith(headers: Record<string, string>): {
  ctx: ExecutionContext;
  req: any;
} {
  const req: any = { headers };
  const ctx = {
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
  return { ctx, req };
}

describe('GuestSessionGuard', () => {
  const jwt = new JwtService({});
  let guard: GuestSessionGuard;

  const sign = (payload: any, opts: any = {}) =>
    jwt.sign(payload, { secret: SECRET, audience: 'guest', ...opts });

  beforeEach(() => {
    process.env.GUEST_JWT_SECRET = SECRET;
    guard = new GuestSessionGuard();
  });

  afterEach(() => {
    delete process.env.GUEST_JWT_SECRET;
  });

  it('accepts a valid guest token and attaches the session', () => {
    const token = sign({ scope: 'guest', bookingId: 'b1', referenceNumber: 'R1', email: 'g@x.com' });
    const { ctx, req } = contextWith({ authorization: `Bearer ${token}` });
    expect(guard.canActivate(ctx)).toBe(true);
    expect(req.guestSession.bookingId).toBe('b1');
    expect(req.guestSession.scope).toBe('guest');
  });

  it('rejects a missing Authorization header', () => {
    const { ctx } = contextWith({});
    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
  });

  it('rejects a non-Bearer header', () => {
    const { ctx } = contextWith({ authorization: 'Basic abc' });
    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
  });

  it('rejects a token signed with the wrong secret', () => {
    const token = jwt.sign({ scope: 'guest', bookingId: 'b1' }, { secret: 'other', audience: 'guest' });
    const { ctx } = contextWith({ authorization: `Bearer ${token}` });
    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
  });

  it('rejects a token with the wrong audience', () => {
    const token = jwt.sign({ scope: 'guest', bookingId: 'b1' }, { secret: SECRET, audience: 'admin' });
    const { ctx } = contextWith({ authorization: `Bearer ${token}` });
    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
  });

  it('rejects a non-guest scope', () => {
    const token = sign({ scope: 'admin', bookingId: 'b1' });
    const { ctx } = contextWith({ authorization: `Bearer ${token}` });
    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
  });

  it('rejects an expired token', () => {
    const token = sign({ scope: 'guest', bookingId: 'b1' }, { expiresIn: '-1s' });
    const { ctx } = contextWith({ authorization: `Bearer ${token}` });
    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
  });

  it('falls back to JWT_SECRET when GUEST_JWT_SECRET is unset', () => {
    delete process.env.GUEST_JWT_SECRET;
    process.env.JWT_SECRET = SECRET;
    const token = sign({ scope: 'guest', bookingId: 'b1' });
    const { ctx } = contextWith({ authorization: `Bearer ${token}` });
    expect(guard.canActivate(ctx)).toBe(true);
    delete process.env.JWT_SECRET;
  });
});

describe('guestSessionOf', () => {
  it('returns the attached session', () => {
    expect(guestSessionOf({ guestSession: { bookingId: 'b1' } })).toEqual({ bookingId: 'b1' });
  });

  it('throws when no session is present', () => {
    expect(() => guestSessionOf({})).toThrow(UnauthorizedException);
  });
});
