import { describe, expect, it } from 'vitest';
import { MockPlacesProvider } from '../src/discovery/mockPlaces';
import { normalizePhone } from '../src/discovery/enrich';

describe('MockPlacesProvider', () => {
  const provider = new MockPlacesProvider();

  it('is deterministic for the same query (re-runs hit the duplicate path)', async () => {
    const a = await provider.searchText('dentist in Austin');
    const b = await provider.searchText('dentist in Austin');
    expect(a.places.map((p) => p.placeId)).toEqual(b.places.map((p) => p.placeId));
  });

  it('paginates with a next page token', async () => {
    const p1 = await provider.searchText('cafe in Seattle');
    const p2 = await provider.searchText('cafe in Seattle', p1.nextPageToken);
    const p3 = await provider.searchText('cafe in Seattle', p2.nextPageToken);
    expect(p1.places).toHaveLength(20);
    expect(p3.nextPageToken).toBeUndefined();
    const ids = new Set([...p1.places, ...p2.places, ...p3.places].map((p) => p.placeId));
    expect(ids.size).toBe(60);
  });

  it('includes the same business under two place ids (secondary de-dup case)', async () => {
    const all = [
      ...(await provider.searchText('gym in Denver')).places,
      ...(await provider.searchText('gym in Denver', '20')).places,
    ];
    expect(normalizePhone(all[17]!.phone)).toBe(normalizePhone(all[3]!.phone));
    expect(all[17]!.placeId).not.toBe(all[3]!.placeId);
  });
});
