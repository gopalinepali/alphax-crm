import { describe, expect, it } from 'vitest';
import { heuristicScore } from '../src/ai/heuristic';
import type { IcpForScoring, LeadForScoring } from '../src/ai/types';
import { tierFor } from '../src/ai/types';

const icp: IcpForScoring = {
  description: 'Websites for dental clinics',
  targetCategories: ['dentist'],
  targetLocations: ['Austin'],
  keywords: ['family', 'cosmetic'],
  excludedKeywords: ['franchise'],
  minRating: 4,
  minReviews: 25,
  requireWebsite: false,
  version: 1,
};

const ideal: LeadForScoring = {
  name: 'Bright Family Dentist',
  category: 'Dentist',
  address: '1 Main St, Austin',
  city: 'Austin',
  website: 'https://brightsmiles.example.com',
  rating: 4.8,
  reviewCount: 220,
  businessStatus: 'OPERATIONAL',
};

describe('heuristicScore', () => {
  it('rates a lead that matches every ICP criterion as HOT', () => {
    const r = heuristicScore(ideal, icp);
    expect(r.tier).toBe('HOT');
    expect(r.score).toBeGreaterThanOrEqual(70);
    expect(r.reasoning).toContain('Bright Family Dentist');
    expect(r.factors.some((f) => f.factor === 'Category match')).toBe(true);
  });

  it('penalises excluded keywords and closed businesses', () => {
    const good = heuristicScore(ideal, icp).score;
    const excluded = heuristicScore({ ...ideal, name: 'Smile Franchise Dentist' }, icp).score;
    const closed = heuristicScore({ ...ideal, businessStatus: 'CLOSED_PERMANENTLY' }, icp).score;
    expect(excluded).toBeLessThan(good - 20);
    expect(closed).toBeLessThan(good - 30);
  });

  it('changes when the ICP changes (re-evaluation is meaningful)', () => {
    const before = heuristicScore(ideal, icp).score;
    const after = heuristicScore(ideal, { ...icp, targetCategories: ['restaurant'], targetLocations: ['Seattle'], version: 2 }).score;
    expect(after).toBeLessThan(before);
  });

  it('always stays within 0..100 and gives a consistent tier', () => {
    const worst = heuristicScore(
      { name: 'Franchise', rating: 1, reviewCount: 0, businessStatus: 'CLOSED_PERMANENTLY' },
      { ...icp, requireWebsite: true },
    );
    expect(worst.score).toBeGreaterThanOrEqual(0);
    expect(worst.tier).toBe(tierFor(worst.score));
  });

  it('tier boundaries', () => {
    expect(tierFor(70)).toBe('HOT');
    expect(tierFor(69)).toBe('WARM');
    expect(tierFor(45)).toBe('WARM');
    expect(tierFor(44)).toBe('COLD');
  });
});
