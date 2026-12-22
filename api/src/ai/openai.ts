import type { ZodType, ZodTypeDef } from 'zod';
import { config } from '../config';
import { acquireSlot } from '../lib/rateLimiter';

/** Transient failure: the caller (a queue job) should retry with backoff. */
export class RetryableAiError extends Error {}
/** Permanent failure for this input: retrying will not help, fall back instead. */
export class FatalAiError extends Error {}

export interface ChatJsonOptions<T> {
  system: string;
  user: string;
  schema: ZodType<T, ZodTypeDef, unknown>;
  temperature?: number;
  maxTokens?: number;
  fetchImpl?: typeof fetch;
  skipRateLimit?: boolean;
}

/**
 * Calls the OpenAI Chat Completions API in JSON mode and validates the result
 * with a zod schema. Kept dependency-free (plain fetch) and small on purpose.
 */
export async function chatJson<T>(opts: ChatJsonOptions<T>): Promise<T> {
  const doFetch = opts.fetchImpl ?? fetch;
  if (!opts.skipRateLimit) await acquireSlot('openai', config.AI_RATE_LIMIT_PER_MIN, 60_000);

  let res: Response;
  try {
    res = await doFetch(`${config.OPENAI_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: config.OPENAI_MODEL,
        temperature: opts.temperature ?? 0.2,
        max_tokens: opts.maxTokens ?? 700,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: opts.system },
          { role: 'user', content: opts.user },
        ],
      }),
      signal: AbortSignal.timeout(config.OPENAI_TIMEOUT_MS),
    });
  } catch (err) {
    throw new RetryableAiError(`OpenAI request failed: ${(err as Error).message}`);
  }

  if (res.status === 429 || res.status >= 500) {
    throw new RetryableAiError(`OpenAI responded ${res.status}`);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new FatalAiError(`OpenAI responded ${res.status}: ${text.slice(0, 200)}`);
  }

  const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = body.choices?.[0]?.message?.content;
  if (!content) throw new FatalAiError('OpenAI returned an empty completion');

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new FatalAiError('OpenAI returned invalid JSON');
  }
  const result = opts.schema.safeParse(parsed);
  if (!result.success) {
    throw new FatalAiError(`OpenAI output failed validation: ${result.error.issues[0]?.message}`);
  }
  return result.data;
}
