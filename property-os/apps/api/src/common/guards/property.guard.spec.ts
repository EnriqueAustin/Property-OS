import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PropertyGuard } from './property.guard';
import {
  PropertyUser,
  PropertyUserRole,
} from '../../modules/properties/entities/property-user.entity';
import { Permission } from '../permissions/permissions.enum';

function ctx(req: any) {
  return {
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => 'h',
    getClass: () => 'c',
  } as any;
}

function setup(link: PropertyUser | null, required: Permission[] | undefined) {
  const repo: any = { findOne: jest.fn().mockResolvedValue(link) };
  const reflector = { getAllAndOverride: jest.fn().mockReturnValue(required) } as unknown as Reflector;
  const guard = new PropertyGuard(repo, reflector);
  const req: any = { user: { userId: 'u1' }, params: { propertyId: 'p1' } };
  return { guard, req };
}

const link = (role: PropertyUserRole, permissions: Permission[] = []) =>
  Object.assign(new PropertyUser(), { role, permissions });

describe('PropertyGuard', () => {
  it('lets a front-desk user with empty permissions take payments (role default)', async () => {
    const { guard, req } = setup(link(PropertyUserRole.STAFF), [Permission.PAYMENTS_MANAGE]);
    await expect(guard.canActivate(ctx(req))).resolves.toBe(true);
    expect(req.propertyUser.role).toBe(PropertyUserRole.STAFF);
  });

  it('lets a manager with empty permissions through but not data export', async () => {
    const ok = setup(link(PropertyUserRole.MANAGER), [Permission.BOOKINGS_VIEW]);
    await expect(ok.guard.canActivate(ctx(ok.req))).resolves.toBe(true);
    const no = setup(link(PropertyUserRole.MANAGER), [Permission.DATA_EXPORT]);
    await expect(no.guard.canActivate(ctx(no.req))).rejects.toThrow(ForbiddenException);
  });

  it('denies housekeeping outside its preset', async () => {
    const { guard, req } = setup(link(PropertyUserRole.HOUSEKEEPING), [Permission.PAYMENTS_VIEW]);
    await expect(guard.canActivate(ctx(req))).rejects.toThrow(ForbiddenException);
  });

  it('honours explicit overrides over role defaults', async () => {
    const { guard, req } = setup(
      link(PropertyUserRole.STAFF, [Permission.BOOKINGS_VIEW]),
      [Permission.PAYMENTS_MANAGE],
    );
    await expect(guard.canActivate(ctx(req))).rejects.toThrow(ForbiddenException);
  });

  it('rejects users with no active link', async () => {
    const { guard, req } = setup(null, undefined);
    await expect(guard.canActivate(ctx(req))).rejects.toThrow('No access to this property');
  });
});
