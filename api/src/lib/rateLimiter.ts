import { redis } from './redis';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Distributed fixed-window rate limiter backed by Redis.
 * Every worker replica shares the same window, so scaling workers out does not
 * multiply the request rate we send to Google / OpenAI.
 * Waits (up to maxWaitMs) for a free slot instead of failing.
 */
export async function acquireSlot(
  name: string,
  limit: number,
  windowMs: number,
  maxWaitMs = 60_000,
): Promise<void> {
  const started = Date.now();
  for (;;) {
    const window = Math.floor(Date.now() / windowMs);
    const key = `ratelimit:${name}:${window}`;
    const count = await redis().incr(key);
    if (count === 1) await redis().pexpire(key, windowMs * 2);
    if (count <= limit) return;
    if (Date.now() - started > maxWaitMs) {
      throw new Error(`Rate limiter "${name}" wait exceeded ${maxWaitMs}ms`);
    }
    const msToNextWindow = windowMs - (Date.now() % windowMs);
    await sleep(msToNextWindow + Math.floor(Math.random() * 50));
  }
}
