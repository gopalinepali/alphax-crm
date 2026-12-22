import { createHash } from 'node:crypto';
import type { PlaceResult, PlacesProvider, SearchPage } from './types';

/** Small deterministic PRNG so the same query always yields the same businesses. */
function rng(seed: string) {
  let h = parseInt(createHash('sha256').update(seed).digest('hex').slice(0, 8), 16);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PREFIXES = ['Golden', 'Urban', 'Blue Harbor', 'Evergreen', 'Summit', 'Bright', 'Maple', 'Riverside', 'Northside', 'Elite', 'Prime', 'Corner', 'Family', 'Metro', 'Oak & Pine', 'Sunrise', 'Silver', 'Crescent', 'Heritage', 'Pioneer'];
const SUFFIXES = ['Co.', 'Studio', 'Group', 'Collective', 'House', 'Partners', 'Center', 'Lab', '& Sons', 'Hub'];
const STREETS = ['Main St', 'Market St', 'Oak Ave', 'Broadway', 'King St', 'Park Ave', 'Elm St', 'High St', 'Church Rd', 'Mission St'];
const PAGE_SIZE = 20;
const TOTAL = 60;

/**
 * Offline stand-in for Google Places, used when GOOGLE_PLACES_API_KEY is empty.
 * Deterministic per query, so running the same campaign twice exercises the
 * duplicate-handling path. A few results intentionally share a phone/website
 * with another result to exercise secondary (non-place-id) de-duplication.
 */
export class MockPlacesProvider implements PlacesProvider {
  readonly name = 'mock_places';

  async searchText(query: string, pageToken?: string): Promise<SearchPage> {
    const all = this.generate(query);
    const offset = pageToken ? Number(pageToken) || 0 : 0;
    const places = all.slice(offset, offset + PAGE_SIZE);
    const next = offset + PAGE_SIZE < all.length ? String(offset + PAGE_SIZE) : undefined;
    await new Promise((r) => setTimeout(r, 150)); // feel like a network call
    return { places, nextPageToken: next };
  }

  private generate(query: string): PlaceResult[] {
    const rand = rng(query.toLowerCase().trim());
    const [what, where] = query.split(/\s+in\s+/i);
    const category = (what ?? 'business').split(/\s+/).slice(0, 2).join(' ').trim() || 'business';
    const city = (where ?? 'Springfield').trim();
    const titleCat = category.replace(/\b\w/g, (c) => c.toUpperCase());
    const results: PlaceResult[] = [];

    for (let i = 0; i < TOTAL; i++) {
      const name = `${PREFIXES[Math.floor(rand() * PREFIXES.length)]} ${titleCat} ${SUFFIXES[Math.floor(rand() * SUFFIXES.length)]}`;
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '');
      const hasSite = rand() > 0.25;
      const phone = `+1 555-${String(100 + Math.floor(rand() * 900))}-${String(1000 + Math.floor(rand() * 9000))}`;
      const closed = rand() < 0.05;
      results.push({
        placeId: `mock_${createHash('md5').update(`${query}|${i}`).digest('hex').slice(0, 16)}`,
        name,
        category: titleCat,
        address: `${1 + Math.floor(rand() * 999)} ${STREETS[Math.floor(rand() * STREETS.length)]}, ${city}`,
        phone,
        website: hasSite ? `https://www.${slug}.example.com` : null,
        rating: Math.round((2.8 + rand() * 2.2) * 10) / 10,
        reviewCount: Math.floor(rand() * rand() * 900),
        latitude: 40 + rand(),
        longitude: -74 + rand(),
        businessStatus: closed ? 'CLOSED_TEMPORARILY' : 'OPERATIONAL',
      });
    }
    // Same business listed twice under different place ids (common in real data).
    for (const [dup, orig] of [[17, 3], [42, 11]] as const) {
      results[dup] = { ...results[dup]!, phone: results[orig]!.phone, website: results[orig]!.website };
    }
    return results;
  }
}
