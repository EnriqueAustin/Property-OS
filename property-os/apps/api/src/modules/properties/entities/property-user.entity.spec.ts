import { PropertyUser, PropertyUserRole } from './property-user.entity';
import {
  ALL_PERMISSIONS,
  DEFAULT_PERMISSIONS,
  Permission,
} from '../../../common/permissions/permissions.enum';

const make = (role: PropertyUserRole, permissions: Permission[] = []) =>
  Object.assign(new PropertyUser(), { role, permissions });

describe('PropertyUser effective permissions', () => {
  it('owner always has everything, even with a restricted list', () => {
    const pu = make(PropertyUserRole.OWNER, [Permission.BOOKINGS_VIEW]);
    expect(pu.getEffectivePermissions().sort()).toEqual([...ALL_PERMISSIONS].sort());
    expect(pu.hasPermission(Permission.DATA_EXPORT)).toBe(true);
  });

  it('falls back to role defaults when permissions are empty', () => {
    const manager = make(PropertyUserRole.MANAGER);
    expect(manager.hasPermission(Permission.BOOKINGS_MANAGE)).toBe(true);
    expect(manager.hasPermission(Permission.STAFF_MANAGE)).toBe(true);
    expect(manager.hasPermission(Permission.DATA_EXPORT)).toBe(false);
    expect(manager.hasPermission(Permission.SETTINGS_MANAGE)).toBe(false);
  });

  it('front desk can take payments, invoice, block rooms and use the folio', () => {
    const fd = make(PropertyUserRole.STAFF);
    for (const p of [
      Permission.PAYMENTS_VIEW,
      Permission.PAYMENTS_MANAGE,
      Permission.FRONTDESK_MANAGE,
    ]) {
      expect(fd.hasPermission(p)).toBe(true);
    }
    expect(fd.hasPermission(Permission.INVENTORY_MANAGE)).toBe(false);
    expect(fd.hasPermission(Permission.STAFF_MANAGE)).toBe(false);
    expect(fd.hasPermission(Permission.DATA_EXPORT)).toBe(false);
    expect(fd.hasPermission(Permission.CHANNELS_MANAGE)).toBe(false);
  });

  it('housekeeping gets housekeeping plus minimal reads only', () => {
    const hk = make(PropertyUserRole.HOUSEKEEPING);
    expect(hk.getEffectivePermissions().sort()).toEqual(
      [...DEFAULT_PERMISSIONS.housekeeping].sort(),
    );
    expect(hk.hasPermission(Permission.HOUSEKEEPING_MANAGE)).toBe(true);
    expect(hk.hasPermission(Permission.BOOKINGS_MANAGE)).toBe(false);
    expect(hk.hasPermission(Permission.PAYMENTS_VIEW)).toBe(false);
  });

  it('a non-empty list is an explicit override', () => {
    const pu = make(PropertyUserRole.STAFF, [Permission.REPORTS_VIEW]);
    expect(pu.getEffectivePermissions()).toEqual([Permission.REPORTS_VIEW]);
    expect(pu.hasPermission(Permission.PAYMENTS_MANAGE)).toBe(false);
    expect(pu.hasPermission(Permission.REPORTS_VIEW)).toBe(true);
  });

  it('returns a copy so callers cannot mutate role defaults', () => {
    make(PropertyUserRole.STAFF).getEffectivePermissions().length = 0;
    expect(DEFAULT_PERMISSIONS.staff.length).toBeGreaterThan(0);
  });
});
