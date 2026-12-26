import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { PlatformAdminGuard } from './guards/platform-admin.guard';

function ctxWithUser(user: any): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('PlatformAdminGuard', () => {
  const guard = new PlatformAdminGuard();

  it('allows a super_admin', () => {
    expect(guard.canActivate(ctxWithUser({ platform_role: 'super_admin' }))).toBe(true);
  });

  it('rejects a user without platform_role', () => {
    expect(() => guard.canActivate(ctxWithUser({ userId: 'u1' }))).toThrow(ForbiddenException);
  });

  it('rejects a user with a non-admin platform_role', () => {
    expect(() => guard.canActivate(ctxWithUser({ platform_role: 'owner' }))).toThrow(
      ForbiddenException,
    );
  });

  it('rejects when there is no user on the request', () => {
    expect(() => guard.canActivate(ctxWithUser(undefined))).toThrow(ForbiddenException);
  });
});
