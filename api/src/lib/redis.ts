import IORedis, { Redis } from 'ioredis';
import { config } from '../config';

let shared: Redis | null = null;

/** Connection options BullMQ requires (blocking commands must not time out). */
export function createRedis(): Redis {
  return new IORedis(config.REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: true });
}

/** Shared connection for caching / rate limiting (not for BullMQ workers). */
export function redis(): Redis {
  if (!shared) shared = createRedis();
  return shared;
}

export async function cacheGetJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await redis().get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null; // cache is best-effort: never fail a request because Redis hiccuped
  }
}

export async function cacheSetJson(key: string, value: unknown, ttlSec: number): Promise<void> {
  try {
    await redis().set(key, JSON.stringify(value), 'EX', ttlSec);
  } catch {
    /* best-effort */
  }
}

export async function closeRedis() {
  if (shared) await shared.quit().catch(() => undefined);
  shared = null;
}
