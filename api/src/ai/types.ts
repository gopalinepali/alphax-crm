import { z } from 'zod';

export interface LeadForScoring {
  name: string;
  category?: string | null;
  address?: string | null;
  city?: string | null;
  website?: string | null;
  phone?: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  businessStatus?: string | null;
  description?: string | null;
}

export interface IcpForScoring {
  description: string;
  targetCategories: string[];
  targetLocations: string[];
  keywords: string[];
  excludedKeywords: string[];
  minRating: number | null;
  minReviews: number | null;
  requireWebsite: boolean;
  version: number;
}

export const scoreFactorSchema = z.object({
  factor: z.string().min(1).max(80),
  impact: z.enum(['positive', 'negative', 'neutral']),
  detail: z.string().max(300),
});

export const scoreResultSchema = z.object({
  score: z.number().min(0).max(100).transform((n) => Math.round(n)),
  tier: z.enum(['HOT', 'WARM', 'COLD']),
  reasoning: z.string().min(1).max(1200),
  factors: z.array(scoreFactorSchema).max(10),
});

export type ScoreFactor = z.infer<typeof scoreFactorSchema>;
export type ScoreResult = z.infer<typeof scoreResultSchema> & { provider: string };

export const tierFor = (score: number): 'HOT' | 'WARM' | 'COLD' =>
  score >= 70 ? 'HOT' : score >= 45 ? 'WARM' : 'COLD';
