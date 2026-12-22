import { describe, expect, it } from 'vitest';
import { cityFromAddress, dedupeKeyFor, enrichPlace, extractDomain, normalizePhone } from '../src/discovery/enrich';
import { buildQuery } from '../src/discovery/provider';

describe('normalisation used for de-duplication', () => {
  it('normalises phone formats to the same value', () => {
    expect(normalizePhone('+1 (512) 555-0101')).toBe('5125550101');
    expect(normalizePhone('512.555.0101')).toBe('5125550101');
    expect(normalizePhone('123')).toBeNull();
    expect(normalizePhone(null)).toBeNull();
  });

  it('extracts a bare domain', () => {
    expect(extractDomain('https://www.Example.com/about?x=1')).toBe('example.com');
    expect(extractDomain('example.org')).toBe('example.org');
    expect(extractDomain('not a url')).toBeNull();
  });

  it('extracts a city from common address shapes', () => {
    expect(cityFromAddress('123 Main St, Austin, TX 78701, USA')).toBe('Austin');
    expect(cityFromAddress('1 Main St, Austin')).toBe('Austin');
    expect(cityFromAddress('Nowhere')).toBeNull();
  });

  it('prefers place id, then domain, then phone, then name+address', () => {
    expect(dedupeKeyFor({ placeId: 'abc', domain: 'x.com', name: 'X' })).toBe('place:abc');
    expect(dedupeKeyFor({ domain: 'x.com', normalizedPhone: '5551234567', name: 'X' })).toBe('domain:x.com');
    expect(dedupeKeyFor({ normalizedPhone: '5551234567', name: 'X' })).toBe('phone:5551234567');
    expect(dedupeKeyFor({ name: 'Joe’s Cafe', address: '1 Main' })).toBe('name:joescafe|1main');
  });

  it('enriches a place without network access by default', async () => {
    const e = await enrichPlace(
      { placeId: 'p1', name: '  Cafe  ', website: 'https://www.cafe.com', phone: '+1 555 123 4567', address: '1 A St, Seattle' },
      { fetchWebsite: false },
    );
    expect(e).toMatchObject({ dedupeKey: 'place:p1', name: 'Cafe', domain: 'cafe.com', normalizedPhone: '5551234567', city: 'Seattle' });
  });

  it('builds a Places text query', () => {
    expect(buildQuery('dentist', ['family', 'cosmetic'], ' Austin ')).toBe('dentist family cosmetic in Austin');
  });
});
