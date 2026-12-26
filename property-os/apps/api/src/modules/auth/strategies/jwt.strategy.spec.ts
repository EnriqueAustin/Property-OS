import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtStrategy, cookieExtractor, ACCESS_COOKIE } from './jwt.strategy';

describe('cookieExtractor', () => {
  it('returns the access token from the cookie', () => {
    const req: any = { cookies: { [ACCESS_COOKIE]: 'the-token' } };
    expect(cookieExtractor(req)).toBe('the-token');
  });

  it('returns null when no cookie is present', () => {
    expect(cookieExtractor({} as any)).toBeNull();
    expect(cookieExtractor({ cookies: {} } as any)).toBeNull();
  });
});

describe('JwtStrategy.validate', () => {
  const config = { get: jest.fn().mockReturnValue('secret') } as unknown as ConfigService;
  const usersRepo = { findOne: jest.fn() };
  const strategy = new JwtStrategy(config, usersRepo as any);

  beforeEach(() => jest.clearAllMocks());

  it('returns the user context including platform_role', async () => {
    usersRepo.findOne.mockResolvedValue({
      id: 'u1',
      email: 'a@b.com',
      role: 'owner',
      is_active: true,
      suspended_at: null,
      platform_role: 'super_admin',
      email_verified: true,
    });

    const result = await strategy.validate({ sub: 'u1' });

    expect(result).toEqual(
      expect.objectContaining({ userId: 'u1', sub: 'u1', platform_role: 'super_admin' }),
    );
  });

  it('rejects a suspended user', async () => {
    usersRepo.findOne.mockResolvedValue({
      id: 'u1',
      is_active: true,
      suspended_at: new Date(),
    });

    await expect(strategy.validate({ sub: 'u1' })).rejects.toThrow(UnauthorizedException);
  });

  it('rejects an unknown or inactive user', async () => {
    usersRepo.findOne.mockResolvedValue(null);
    await expect(strategy.validate({ sub: 'u1' })).rejects.toThrow(UnauthorizedException);

    usersRepo.findOne.mockResolvedValue({ id: 'u1', is_active: false });
    await expect(strategy.validate({ sub: 'u1' })).rejects.toThrow(UnauthorizedException);
  });
});
