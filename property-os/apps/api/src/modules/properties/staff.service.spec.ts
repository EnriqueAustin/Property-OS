import { ConflictException, ForbiddenException } from '@nestjs/common';
import {
  PropertyUser,
  PropertyUserRole,
} from './entities/property-user.entity';
import { StaffService } from './staff.service';

const member = (values: Partial<PropertyUser>) =>
  Object.assign(new PropertyUser(), {
    id: 'm1',
    property_id: 'p1',
    user_id: 'u1',
    role: PropertyUserRole.STAFF,
    permissions: [],
    is_active: true,
    accepted_at: new Date(),
    ...values,
  });

const owner = member({ id: 'm0', user_id: 'u0', role: PropertyUserRole.OWNER });
const manager = member({
  id: 'm9',
  user_id: 'u9',
  role: PropertyUserRole.MANAGER,
});
const pending = (values: Partial<PropertyUser> = {}) =>
  member({
    is_active: false,
    accepted_at: null,
    invited_as: { first_name: 'Typed', last_name: 'Name' },
    user: {
      email: 'new@example.com',
      first_name: 'Real',
      phone: '082',
    } as PropertyUser['user'],
    ...values,
  });

describe('StaffService', () => {
  const members = {
    findOne: jest.fn(),
    find: jest.fn(),
    count: jest.fn(),
    save: jest.fn((m: unknown) => Promise.resolve(m)),
    update: jest.fn(),
    query: jest.fn(),
  };
  const email = { send: jest.fn() };
  let service: StaffService;

  beforeEach(() => {
    jest.clearAllMocks();
    members.update.mockResolvedValue({ affected: 1 });
    members.query.mockResolvedValue([]);
    email.send.mockResolvedValue({ success: true });
    service = new StaffService(
      members as never,
      {} as never,
      {
        findOne: jest.fn().mockResolvedValue({ id: 'p1', name: 'Inn & Out' }),
      } as never,
      { get: () => 'https://app.example.com/' } as never,
      email as never,
    );
  });

  it('shows only what was typed until the person accepts', async () => {
    members.find.mockResolvedValue([pending()]);
    const [row] = await service.listStaff('p1', owner);
    expect(row).toMatchObject({
      pending: true,
      user_id: null,
      first_name: 'Typed',
      email: 'new@example.com',
      phone: null,
      last_login_at: null,
    });
  });

  it('resends with a new link, storing only its hash', async () => {
    members.findOne.mockResolvedValue(pending());
    const result = await service.resendInvite('p1', 'm1', owner);
    const [{ html }] = email.send.mock.calls[0];
    const token =
      /https:\/\/app\.example\.com\/accept-invite\?token=([0-9a-f]{64})/.exec(
        html,
      )![1];
    expect(result.emailSent).toBe(true);
    expect(JSON.stringify([result, members.update.mock.calls])).not.toContain(
      token,
    );
    expect(html).toContain('Inn &amp; Out');
  });

  it.each([
    ['fails', () => Promise.resolve({ success: false, error: 'x' })],
    ['throws', () => Promise.reject(new Error('x'))],
  ])('reports when sending %s', async (_, send) => {
    members.findOne.mockResolvedValue(pending());
    email.send.mockImplementation(send);
    expect((await service.resendInvite('p1', 'm1', owner)).emailSent).toBe(
      false,
    );
  });

  it('applies the inviting rules to a resend', async () => {
    members.findOne.mockResolvedValue(
      pending({ role: PropertyUserRole.OWNER }),
    );
    await expect(service.resendInvite('p1', 'm1', manager)).rejects.toThrow(
      ForbiddenException,
    );
    members.findOne.mockResolvedValue(member({}));
    await expect(service.resendInvite('p1', 'm1', owner)).rejects.toThrow(
      ConflictException,
    );
    expect(email.send).not.toHaveBeenCalled();
  });

  it('cannot switch on someone who has not accepted', async () => {
    members.findOne.mockResolvedValue(pending());
    await expect(service.toggleActive('p1', 'm1', owner)).rejects.toThrow(
      ConflictException,
    );
    expect(members.save).not.toHaveBeenCalled();
  });

  it('counts only active owners when protecting the last one', async () => {
    members.findOne.mockResolvedValue(owner);
    members.count.mockResolvedValue(1);
    await expect(service.removeStaff('p1', 'm0', owner)).rejects.toThrow(
      'Cannot remove the last owner',
    );
    expect(members.count).toHaveBeenCalledWith({
      where: { property_id: 'p1', role: 'owner', is_active: true },
    });
  });
});
