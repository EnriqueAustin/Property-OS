import { ConfigService } from '@nestjs/config';
import { existsSync, unlinkSync } from 'fs';
import { join } from 'path';
import { StorageService, StorableFile } from './storage.service';

function makeConfig(values: Record<string, any> = {}): ConfigService {
  return {
    get: (key: string, def?: any) => (key in values ? values[key] : def),
  } as unknown as ConfigService;
}

// A minimal valid PNG (magic header is validated upstream; storage just writes bytes).
const pngBuffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03]);
const file: StorableFile = { buffer: pngBuffer, ext: 'png', mime: 'image/png' };

describe('StorageService (local driver)', () => {
  const uploadsDir = join(process.cwd(), 'uploads');
  const written: string[] = [];

  afterAll(() => {
    for (const key of written) {
      const p = join(uploadsDir, key);
      if (existsSync(p)) unlinkSync(p);
    }
  });

  it('saves a file to disk and returns a key + /uploads URL', async () => {
    const svc = new StorageService(makeConfig({ STORAGE_DRIVER: 'local' }));
    const stored = await svc.save(file);
    written.push(stored.key);

    expect(stored.key).toMatch(/\.png$/);
    expect(stored.url).toBe(`/uploads/${stored.key}`);
    expect(existsSync(join(uploadsDir, stored.key))).toBe(true);
  });

  it('prefixes the public URL with STORAGE_PUBLIC_BASE_URL when configured', () => {
    const svc = new StorageService(
      makeConfig({ STORAGE_DRIVER: 'local', STORAGE_PUBLIC_BASE_URL: 'https://cdn.example.com/' }),
    );
    expect(svc.publicUrl('abc.png')).toBe('https://cdn.example.com/uploads/abc.png');
  });

  it('saveMany stores every file in order', async () => {
    const svc = new StorageService(makeConfig({ STORAGE_DRIVER: 'local' }));
    const stored = await svc.saveMany([file, file]);
    stored.forEach((s) => written.push(s.key));
    expect(stored).toHaveLength(2);
    expect(stored[0]!.key).not.toBe(stored[1]!.key);
  });

  it('deletes a stored file', async () => {
    const svc = new StorageService(makeConfig({ STORAGE_DRIVER: 'local' }));
    const stored = await svc.save(file);
    expect(existsSync(join(uploadsDir, stored.key))).toBe(true);
    await svc.delete(stored.key);
    expect(existsSync(join(uploadsDir, stored.key))).toBe(false);
  });

  it('ignores path-traversal keys on delete', async () => {
    const svc = new StorageService(makeConfig({ STORAGE_DRIVER: 'local' }));
    await expect(svc.delete('../package.json')).resolves.toBeUndefined();
    expect(existsSync(join(process.cwd(), 'package.json'))).toBe(true);
  });

  it('defaults to the local driver', () => {
    const svc = new StorageService(makeConfig());
    expect(svc.publicUrl('x.png')).toBe('/uploads/x.png');
  });
});
