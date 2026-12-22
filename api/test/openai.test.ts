import { describe, expect, it, vi, beforeEach } from 'vitest';
import { z } from 'zod';
import { chatJson, FatalAiError, RetryableAiError } from '../src/ai/openai';

const schema = z.object({ score: z.number().min(0).max(100) });

const reply = (status: number, content?: string) =>
  vi.fn(async () =>
    new Response(JSON.stringify(content === undefined ? { error: 'x' } : { choices: [{ message: { content } }] }), { status }),
  ) as unknown as typeof fetch;

describe('chatJson', () => {
  const base = { system: 's', user: 'u', schema, skipRateLimit: true };

  it('parses and validates a JSON completion', async () => {
    await expect(chatJson({ ...base, fetchImpl: reply(200, '{"score": 81}') })).resolves.toEqual({ score: 81 });
  });

  it('treats 429 and 5xx as retryable', async () => {
    await expect(chatJson({ ...base, fetchImpl: reply(429) })).rejects.toBeInstanceOf(RetryableAiError);
    await expect(chatJson({ ...base, fetchImpl: reply(503) })).rejects.toBeInstanceOf(RetryableAiError);
  });

  it('treats network errors as retryable', async () => {
    const boom = vi.fn(async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    await expect(chatJson({ ...base, fetchImpl: boom })).rejects.toBeInstanceOf(RetryableAiError);
  });

  it('treats 4xx, invalid JSON and out-of-schema output as fatal', async () => {
    await expect(chatJson({ ...base, fetchImpl: reply(401) })).rejects.toBeInstanceOf(FatalAiError);
    await expect(chatJson({ ...base, fetchImpl: reply(200, 'not json') })).rejects.toBeInstanceOf(FatalAiError);
    await expect(chatJson({ ...base, fetchImpl: reply(200, '{"score": 900}') })).rejects.toBeInstanceOf(FatalAiError);
  });
});

describe('scoreLead fallback behaviour', () => {
  beforeEach(() => vi.resetModules());

  async function loadWith(chatJsonImpl: () => Promise<unknown>) {
    vi.doMock('../src/config', async (orig) => ({ ...(await orig<object>()), aiEnabled: () => true }));
    vi.doMock('../src/ai/openai', async (orig) => ({ ...(await orig<object>()), chatJson: vi.fn(chatJsonImpl) }));
    return import('../src/ai/scoring');
  }
  const lead = { name: 'Test Dental', category: 'Dentist', rating: 4.5, reviewCount: 80, website: 'https://t.example' };
  const icp = { description: '', targetCategories: ['dentist'], targetLocations: [], keywords: [], excludedKeywords: [], minRating: null, minReviews: null, requireWebsite: false, version: 1 };

  it('uses the model result and derives the tier from the score', async () => {
    const { scoreLead } = await loadWith(async () => ({ score: 50, tier: 'HOT', reasoning: 'ok', factors: [] }));
    const r = await scoreLead(lead, icp);
    expect(r.score).toBe(50);
    expect(r.tier).toBe('WARM');
    expect(r.provider).toMatch(/^openai:/);
  });

  it('re-throws retryable errors so the queue can retry', async () => {
    const { RetryableAiError: R } = await import('../src/ai/openai');
    const { scoreLead } = await loadWith(async () => {
      throw new R('429');
    });
    await expect(scoreLead(lead, icp)).rejects.toThrow('429');
  });

  it('falls back to the heuristic on the final attempt', async () => {
    const { RetryableAiError: R } = await import('../src/ai/openai');
    const { scoreLead } = await loadWith(async () => {
      throw new R('429');
    });
    const r = await scoreLead(lead, icp, { isFinalAttempt: true });
    expect(r.provider).toBe('heuristic-fallback');
    expect(r.score).toBeGreaterThan(0);
  });
});
