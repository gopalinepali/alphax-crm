import { config } from '../config';
import type { PlaceResult } from './types';

export function normalizePhone(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 7) return null;
  return digits.slice(-10); // ignore country-code formatting differences
}

export function extractDomain(url?: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.startsWith('http') ? url : `https://${url}`);
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

export function cityFromAddress(address?: string | null): string | null {
  if (!address) return null;
  const parts = address.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  // "123 Main St, Austin, TX 78701, USA" -> "Austin"; "1 Main St, Austin" -> "Austin"
  const candidate = parts.length >= 4 ? parts[parts.length - 3] : parts[1];
  return candidate?.replace(/\d+/g, '').trim() || null;
}

/** Primary identity: Google place id; falls back to domain, phone, then name+address. */
export function dedupeKeyFor(p: { placeId?: string | null; domain?: string | null; normalizedPhone?: string | null; name: string; address?: string | null }): string {
  if (p.placeId) return `place:${p.placeId}`;
  if (p.domain) return `domain:${p.domain}`;
  if (p.normalizedPhone) return `phone:${p.normalizedPhone}`;
  return `name:${p.name.toLowerCase().replace(/\W+/g, '')}|${(p.address ?? '').toLowerCase().replace(/\W+/g, '')}`;
}

export interface EnrichedLead {
  dedupeKey: string;
  placeId: string | null;
  name: string;
  category: string | null;
  address: string | null;
  city: string | null;
  phone: string | null;
  normalizedPhone: string | null;
  website: string | null;
  domain: string | null;
  rating: number | null;
  reviewCount: number | null;
  latitude: number | null;
  longitude: number | null;
  businessStatus: string | null;
  description: string | null;
}

/**
 * Optional enrichment from the business's own public homepage (title + meta
 * description). Off by default; only reads publicly served HTML, with a short
 * timeout and size cap, and never follows links or scrapes beyond the homepage.
 */
async function fetchSiteDescription(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      headers: { 'user-agent': 'AlphaXCRM-Enrichment/1.0' },
      redirect: 'follow',
    });
    if (!res.ok || !res.headers.get('content-type')?.includes('text/html')) return null;
    const html = (await res.text()).slice(0, 200_000);
    const meta = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{10,400})["']/i)?.[1];
    const title = html.match(/<title>([^<]{3,200})<\/title>/i)?.[1];
    return (meta ?? title ?? null)?.trim() ?? null;
  } catch {
    return null;
  }
}

export async function enrichPlace(p: PlaceResult, opts = { fetchWebsite: config.ENRICH_FETCH_WEBSITES }): Promise<EnrichedLead> {
  const domain = extractDomain(p.website);
  const normalizedPhone = normalizePhone(p.phone);
  const description = opts.fetchWebsite && p.website ? await fetchSiteDescription(p.website) : null;
  return {
    dedupeKey: dedupeKeyFor({ placeId: p.placeId, domain, normalizedPhone, name: p.name, address: p.address }),
    placeId: p.placeId ?? null,
    name: p.name.trim(),
    category: p.category ?? null,
    address: p.address ?? null,
    city: cityFromAddress(p.address),
    phone: p.phone ?? null,
    normalizedPhone,
    website: p.website ?? null,
    domain,
    rating: p.rating ?? null,
    reviewCount: p.reviewCount ?? null,
    latitude: p.latitude ?? null,
    longitude: p.longitude ?? null,
    businessStatus: p.businessStatus ?? null,
    description,
  };
}
