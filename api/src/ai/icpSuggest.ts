import { z } from 'zod';
import { aiEnabled, config } from '../config';
import { logger } from '../lib/logger';
import { chatJson } from './openai';

export const icpSuggestionSchema = z.object({
  description: z.string().max(1000),
  targetCategories: z.array(z.string().max(60)).max(10),
  keywords: z.array(z.string().max(60)).max(15),
  excludedKeywords: z.array(z.string().max(60)).max(10),
  minRating: z.number().min(0).max(5).nullable(),
  minReviews: z.number().int().min(0).nullable(),
  requireWebsite: z.boolean(),
  rationale: z.string().max(800),
});
export type IcpSuggestion = z.infer<typeof icpSuggestionSchema> & { provider: string };

const STOP = new Set(['the', 'and', 'for', 'with', 'that', 'our', 'we', 'are', 'who', 'to', 'of', 'a', 'in', 'on', 'help', 'sell']);

/** AI feature: turn a plain-English "what we sell" into a structured ICP. */
export async function suggestIcp(businessDescription: string): Promise<IcpSuggestion> {
  if (aiEnabled()) {
    try {
      const out = await chatJson({
        system:
          'You help B2B companies define an Ideal Customer Profile for prospecting local businesses on Google Maps. ' +
          'Categories must be Google-Maps-style business categories (e.g. "dentist", "restaurant"). ' +
          'Respond with JSON: {"description","targetCategories","keywords","excludedKeywords","minRating","minReviews","requireWebsite","rationale"}.',
        user: businessDescription.slice(0, 2000),
        schema: icpSuggestionSchema,
        temperature: 0.4,
      });
      return { ...out, provider: `openai:${config.OPENAI_MODEL}` };
    } catch (err) {
      logger.warn({ err: (err as Error).message }, 'ICP suggestion AI failed, using fallback');
    }
  }
  const words = businessDescription
    .toLowerCase()
    .replace(/[^a-z\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3 && !STOP.has(w));
  return {
    description: businessDescription.slice(0, 1000),
    targetCategories: [],
    keywords: [...new Set(words)].slice(0, 6),
    excludedKeywords: [],
    minRating: 4,
    minReviews: 20,
    requireWebsite: true,
    rationale: 'Offline suggestion (no OpenAI key configured): keywords extracted from your description. Add target categories manually.',
    provider: 'heuristic',
  };
}
