import type { IcpForScoring, LeadForScoring, ScoreFactor, ScoreResult } from './types';
import { tierFor } from './types';

const norm = (s: string | null | undefined) => (s ?? '').toLowerCase();

/**
 * Deterministic rule-based scorer.
 * Used when no OpenAI key is configured, and as the fallback when the model's
 * output cannot be used. It also supplies the "signals" the LLM is given, so
 * both scorers look at the same evidence.
 */
export function heuristicScore(lead: LeadForScoring, icp: IcpForScoring): ScoreResult {
  const factors: ScoreFactor[] = [];
  let score = 30;
  const haystack = [lead.name, lead.category, lead.description, lead.website].map(norm).join(' ');

  // Category fit
  if (icp.targetCategories.length) {
    const hit = icp.targetCategories.find((c) => haystack.includes(norm(c)));
    if (hit) {
      score += 20;
      factors.push({ factor: 'Category match', impact: 'positive', detail: `Matches target category "${hit}".` });
    } else {
      score -= 10;
      factors.push({ factor: 'Category mismatch', impact: 'negative', detail: 'Not in any target category.' });
    }
  }

  // Location fit
  if (icp.targetLocations.length) {
    const loc = norm(`${lead.address} ${lead.city}`);
    const hit = icp.targetLocations.find((l) => loc.includes(norm(l)));
    if (hit) {
      score += 10;
      factors.push({ factor: 'Target location', impact: 'positive', detail: `Located in "${hit}".` });
    } else {
      score -= 5;
      factors.push({ factor: 'Outside target area', impact: 'negative', detail: 'Not in a target location.' });
    }
  }

  // Reputation
  if (lead.rating != null) {
    const min = icp.minRating ?? 4.0;
    if (lead.rating >= min) {
      score += 12;
      factors.push({ factor: 'Strong rating', impact: 'positive', detail: `Rated ${lead.rating} (target ≥ ${min}).` });
    } else {
      score -= 8;
      factors.push({ factor: 'Below rating target', impact: 'negative', detail: `Rated ${lead.rating} (target ≥ ${min}).` });
    }
  }
  if (lead.reviewCount != null) {
    const min = icp.minReviews ?? 20;
    if (lead.reviewCount >= min) {
      score += 10;
      factors.push({ factor: 'Established business', impact: 'positive', detail: `${lead.reviewCount} reviews (target ≥ ${min}).` });
    } else {
      score -= 4;
      factors.push({ factor: 'Few reviews', impact: 'negative', detail: `${lead.reviewCount} reviews (target ≥ ${min}).` });
    }
  }

  // Digital presence
  if (lead.website) {
    score += 8;
    factors.push({ factor: 'Has website', impact: 'positive', detail: 'Reachable online; easier to research and contact.' });
  } else if (icp.requireWebsite) {
    score -= 20;
    factors.push({ factor: 'No website', impact: 'negative', detail: 'ICP requires a website.' });
  } else {
    factors.push({ factor: 'No website', impact: 'neutral', detail: 'No website listed.' });
  }

  // Keywords
  const kwHits = icp.keywords.filter((k) => k && haystack.includes(norm(k)));
  if (kwHits.length) {
    score += Math.min(15, kwHits.length * 5);
    factors.push({ factor: 'Keyword match', impact: 'positive', detail: `Mentions: ${kwHits.slice(0, 4).join(', ')}.` });
  }
  const excluded = icp.excludedKeywords.filter((k) => k && haystack.includes(norm(k)));
  if (excluded.length) {
    score -= 30;
    factors.push({ factor: 'Excluded keyword', impact: 'negative', detail: `Mentions excluded: ${excluded.join(', ')}.` });
  }

  if (lead.businessStatus && lead.businessStatus !== 'OPERATIONAL') {
    score -= 40;
    factors.push({ factor: 'Not operational', impact: 'negative', detail: `Business status: ${lead.businessStatus}.` });
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const tier = tierFor(score);
  const positives = factors.filter((f) => f.impact === 'positive').map((f) => f.factor.toLowerCase());
  const negatives = factors.filter((f) => f.impact === 'negative').map((f) => f.factor.toLowerCase());
  const reasoning =
    `${lead.name} scores ${score}/100 (${tier}) against the ideal customer profile. ` +
    (positives.length ? `Strengths: ${positives.join(', ')}. ` : '') +
    (negatives.length ? `Concerns: ${negatives.join(', ')}.` : 'No major concerns found.');

  return { score, tier, reasoning: reasoning.trim(), factors: factors.slice(0, 10), provider: 'heuristic' };
}
