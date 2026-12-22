import { z } from 'zod';

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().default('postgresql://crm:crm@localhost:5432/crm'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  JWT_SECRET: z.string().min(16).default('dev-only-insecure-secret-change-me'),
  JWT_EXPIRES_IN: z.string().default('12h'),
  CORS_ORIGIN: z.string().default('http://localhost:8080,http://localhost:5173'),

  OPENAI_API_KEY: z.string().optional().default(''),
  OPENAI_MODEL: z.string().default('gpt-4o-mini'),
  OPENAI_BASE_URL: z.string().default('https://api.openai.com/v1'),
  OPENAI_TIMEOUT_MS: z.coerce.number().default(30_000),

  GOOGLE_PLACES_API_KEY: z.string().optional().default(''),
  ENRICH_FETCH_WEBSITES: bool,

  // Third-party rate limits, enforced across all worker replicas via Redis.
  PLACES_RATE_LIMIT_PER_SEC: z.coerce.number().default(5),
  AI_RATE_LIMIT_PER_MIN: z.coerce.number().default(60),

  DISCOVERY_CONCURRENCY: z.coerce.number().default(2),
  SCORING_CONCURRENCY: z.coerce.number().default(4),
  MAX_RESULTS_PER_CAMPAIGN: z.coerce.number().default(60),
  // Cache Places responses and AI scores so identical inputs are not paid for twice.
  PLACES_CACHE_TTL_SEC: z.coerce.number().default(24 * 3600),
  SCORE_CACHE_TTL_SEC: z.coerce.number().default(7 * 24 * 3600),
});

export const config = schema.parse(process.env);
export type Config = typeof config;

export const aiEnabled = () => config.OPENAI_API_KEY.trim().length > 0;
export const placesEnabled = () => config.GOOGLE_PLACES_API_KEY.trim().length > 0;
