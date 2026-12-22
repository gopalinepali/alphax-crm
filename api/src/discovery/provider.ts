import { createHash } from 'node:crypto';
import { config, placesEnabled } from '../config';
import { cacheGetJson, cacheSetJson } from '../lib/redis';
import { acquireSlot } from '../lib/rateLimiter';
import { GooglePlacesProvider } from './googlePlaces';
import { MockPlacesProvider } from './mockPlaces';
import type { PlacesProvider, SearchPage } from './types';

export function getPlacesProvider(): PlacesProvider {
  return placesEnabled() ? new GooglePlacesProvider(config.GOOGLE_PLACES_API_KEY) : new MockPlacesProvider();
}

/**
 * Rate-limited, cached page fetch. Identical queries across tenants within the
 * TTL are served from Redis, which is the biggest single Places cost saving.
 */
export async function fetchPlacesPage(provider: PlacesProvider, query: string, pageToken?: string): Promise<SearchPage> {
  const key = `places:${provider.name}:${createHash('sha256').update(`${query}|${pageToken ?? ''}`).digest('hex')}`;
  const cached = await cacheGetJson<SearchPage>(key);
  if (cached) return cached;
  await acquireSlot(`places:${provider.name}`, config.PLACES_RATE_LIMIT_PER_SEC, 1000);
  const page = await provider.searchText(query, pageToken);
  await cacheSetJson(key, page, config.PLACES_CACHE_TTL_SEC);
  return page;
}

export function buildQuery(category: string, keywords: string[], location: string): string {
  return [category, ...keywords].filter(Boolean).join(' ').trim() + ` in ${location.trim()}`;
}
