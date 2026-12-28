import { DataSource, EntityManager } from 'typeorm';

const RETRYABLE = new Set(['40001', '40P01']);

/** Postgres asks the caller to run the whole transaction again after these. */
export function isRetryableConflict(err: unknown): boolean {
  const e = err as { code?: string; driverError?: { code?: string } } | undefined;
  return RETRYABLE.has(e?.driverError?.code ?? e?.code ?? '');
}

/**
 * SERIALIZABLE transactions fail when an unrelated one overlaps, even another
 * property's. `work` may run several times, so it must reset any outside state.
 */
export async function runSerializable<T>(
  dataSource: DataSource,
  work: (manager: EntityManager) => Promise<T>,
  attempts = 12,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await dataSource.transaction('SERIALIZABLE', work);
    } catch (err) {
      if (attempt >= attempts || !isRetryableConflict(err)) throw err;
      await new Promise((resolve) => setTimeout(resolve, Math.random() * Math.min(400, 25 * 2 ** attempt)));
    }
  }
}
