import { Inject, Injectable, Logger } from '@nestjs/common';
import Redis from 'ioredis';
import { randomUUID } from 'crypto';
import { REDIS_CLIENT } from '../cache/cache.service';

/**
 * Redis-backed distributed lock (audit P1 — "Scheduled jobs aren't
 * multi-instance safe").
 *
 * Acquisition uses `SET key token NX PX ttl` so only one instance can hold a
 * given key at a time. Release is done with a Lua script that only deletes the
 * key when the stored token still matches, so a slow holder can never delete a
 * lock that has since expired and been re-acquired by another instance.
 *
 * When Redis is unavailable (common in dev / tests) every operation degrades
 * gracefully: the caller is told to run anyway rather than block the tick.
 */

// Lua: delete only if the value matches our token (safe release).
const RELEASE_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

// How long to wait on a single Redis command before assuming it's unavailable.
const COMMAND_TIMEOUT_MS = 2000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('redis command timed out')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/** Holds the live LockService so free functions / decorators can reach it. */
let activeLockService: LockService | null = null;

@Injectable()
export class LockService {
  private readonly logger = new Logger(LockService.name);

  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {
    activeLockService = this;
  }

  /**
   * Try to acquire the lock. Resolves to a release token on success, `null`
   * when the lock is already held by someone else, and throws when Redis is
   * unreachable (so callers can decide to degrade).
   */
  async acquire(key: string, ttlMs: number): Promise<string | null> {
    const token = randomUUID();
    const res = await withTimeout(
      this.redis.set(this.prefixed(key), token, 'PX', ttlMs, 'NX') as Promise<
        string | null
      >,
      COMMAND_TIMEOUT_MS,
    );
    return res === 'OK' ? token : null;
  }

  /** Best-effort release; only removes the key if we still own it. */
  async release(key: string, token: string): Promise<void> {
    try {
      await withTimeout(
        this.redis.eval(RELEASE_SCRIPT, 1, this.prefixed(key), token) as Promise<unknown>,
        COMMAND_TIMEOUT_MS,
      );
    } catch (err: any) {
      this.logger.debug(`Lock release failed for ${key}: ${err?.message ?? err}`);
    }
  }

  /**
   * Run `fn` only if this instance wins the lock for `key`. If another instance
   * holds it, `fn` is skipped and `undefined` is returned. If Redis is
   * unavailable, we log and run `fn` anyway so scheduled work still happens in
   * single-instance / dev setups.
   */
  async runExclusive<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T | undefined> {
    let token: string | null;
    try {
      token = await this.acquire(key, ttlMs);
    } catch (err: any) {
      this.logger.warn(
        `Redis lock unavailable for "${key}" (${err?.message ?? err}); running without lock`,
      );
      return fn();
    }

    if (!token) {
      this.logger.debug(`Skipping "${key}": lock held by another instance`);
      return undefined;
    }

    try {
      return await fn();
    } finally {
      await this.release(key, token);
    }
  }

  private prefixed(key: string): string {
    return `lock:${key}`;
  }
}

/**
 * Module-level helper so @Cron/@Interval methods can wrap their body without
 * needing LockService injected into every service constructor. Falls back to
 * running `fn` directly when no LockService has been constructed yet (e.g. in
 * unit tests that instantiate a cron service directly).
 */
export async function runExclusive<T>(
  key: string,
  ttlMs: number,
  fn: () => Promise<T>,
): Promise<T | undefined> {
  if (!activeLockService) {
    return fn();
  }
  return activeLockService.runExclusive(key, ttlMs, fn);
}

/** Test-only hook to reset the module singleton. */
export function __setActiveLockService(svc: LockService | null): void {
  activeLockService = svc;
}
