import {
  LockService,
  runExclusive,
  __setActiveLockService,
} from './lock.service';

type MockRedis = {
  set: jest.Mock;
  eval: jest.Mock;
};

function makeService(redis: Partial<MockRedis>): { service: LockService; redis: MockRedis } {
  const mock: MockRedis = {
    set: jest.fn(),
    eval: jest.fn().mockResolvedValue(1),
    ...redis,
  };
  // Cast through unknown — only set/eval are used.
  const service = new LockService(mock as unknown as any);
  return { service, redis: mock };
}

describe('LockService', () => {
  afterEach(() => {
    __setActiveLockService(null);
    jest.clearAllMocks();
  });

  describe('acquire', () => {
    it('returns a token when the lock is free (SET NX returns OK)', async () => {
      const { service, redis } = makeService({ set: jest.fn().mockResolvedValue('OK') });
      const token = await service.acquire('job', 1000);
      expect(token).toBeTruthy();
      expect(redis.set).toHaveBeenCalledWith('lock:job', expect.any(String), 'PX', 1000, 'NX');
    });

    it('returns null when the lock is already held (SET NX returns null)', async () => {
      const { service } = makeService({ set: jest.fn().mockResolvedValue(null) });
      const token = await service.acquire('job', 1000);
      expect(token).toBeNull();
    });
  });

  describe('release', () => {
    it('runs the compare-and-delete Lua script with the token', async () => {
      const { service, redis } = makeService({});
      await service.release('job', 'tok-123');
      expect(redis.eval).toHaveBeenCalledWith(expect.any(String), 1, 'lock:job', 'tok-123');
    });

    it('does not throw when release fails', async () => {
      const { service } = makeService({ eval: jest.fn().mockRejectedValue(new Error('down')) });
      await expect(service.release('job', 'tok')).resolves.toBeUndefined();
    });
  });

  describe('runExclusive', () => {
    it('runs fn and releases when the lock is acquired', async () => {
      const { service, redis } = makeService({ set: jest.fn().mockResolvedValue('OK') });
      const fn = jest.fn().mockResolvedValue('result');
      const out = await service.runExclusive('job', 1000, fn);
      expect(out).toBe('result');
      expect(fn).toHaveBeenCalledTimes(1);
      expect(redis.eval).toHaveBeenCalledTimes(1); // released
    });

    it('skips fn when another instance holds the lock', async () => {
      const { service } = makeService({ set: jest.fn().mockResolvedValue(null) });
      const fn = jest.fn();
      const out = await service.runExclusive('job', 1000, fn);
      expect(out).toBeUndefined();
      expect(fn).not.toHaveBeenCalled();
    });

    it('degrades to running fn when Redis is unavailable', async () => {
      const { service } = makeService({ set: jest.fn().mockRejectedValue(new Error('ECONNREFUSED')) });
      const fn = jest.fn().mockResolvedValue('ran');
      const out = await service.runExclusive('job', 1000, fn);
      expect(out).toBe('ran');
      expect(fn).toHaveBeenCalledTimes(1);
    });
  });

  describe('module-level runExclusive helper', () => {
    it('runs fn directly when no LockService is registered', async () => {
      __setActiveLockService(null);
      const fn = jest.fn().mockResolvedValue('direct');
      const out = await runExclusive('job', 1000, fn);
      expect(out).toBe('direct');
    });

    it('delegates to the active LockService when one exists', async () => {
      const { service } = makeService({ set: jest.fn().mockResolvedValue('OK') });
      __setActiveLockService(service);
      const spy = jest.spyOn(service, 'runExclusive');
      const fn = jest.fn().mockResolvedValue('x');
      await runExclusive('job', 500, fn);
      expect(spy).toHaveBeenCalledWith('job', 500, fn);
    });
  });
});
