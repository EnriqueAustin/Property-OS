import { runSerializable } from './serializable';

const failing = (code: string, times: number) => {
  let calls = 0;
  const transaction = jest.fn(async () => {
    if (++calls <= times) throw Object.assign(new Error('x'), { driverError: { code } });
    return 'ok';
  });
  return { transaction } as any;
};

describe('runSerializable', () => {
  it('runs again after a serialization failure or deadlock', async () => {
    for (const code of ['40001', '40P01']) {
      const ds = failing(code, 2);
      await expect(runSerializable(ds, jest.fn())).resolves.toBe('ok');
      expect(ds.transaction).toHaveBeenCalledTimes(3);
    }
  });

  it('gives up after the last attempt', async () => {
    const ds = failing('40001', 99);
    await expect(runSerializable(ds, jest.fn(), 3)).rejects.toThrow('x');
    expect(ds.transaction).toHaveBeenCalledTimes(3);
  });

  it('never retries a real double booking', async () => {
    const ds = failing('23P01', 1);
    await expect(runSerializable(ds, jest.fn())).rejects.toThrow('x');
    expect(ds.transaction).toHaveBeenCalledTimes(1);
  });
});
