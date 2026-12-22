import type { PlacesProvider, SearchPage } from './types';

// Only request the fields we store: the field mask decides which Places SKU
// (and price tier) the call is billed at.
const FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.nationalPhoneNumber',
  'places.internationalPhoneNumber',
  'places.websiteUri',
  'places.rating',
  'places.userRatingCount',
  'places.location',
  'places.primaryTypeDisplayName',
  'places.businessStatus',
  'nextPageToken',
].join(',');

interface GooglePlace {
  id: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
  websiteUri?: string;
  rating?: number;
  userRatingCount?: number;
  location?: { latitude?: number; longitude?: number };
  primaryTypeDisplayName?: { text?: string };
  businessStatus?: string;
}

export class GooglePlacesError extends Error {
  constructor(
    message: string,
    public retryable: boolean,
  ) {
    super(message);
  }
}

/** Google Places API (New) — Text Search. */
export class GooglePlacesProvider implements PlacesProvider {
  readonly name = 'google_places';
  constructor(
    private apiKey: string,
    private fetchImpl: typeof fetch = fetch,
  ) {}

  async searchText(query: string, pageToken?: string): Promise<SearchPage> {
    const res = await this.fetchImpl('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Goog-Api-Key': this.apiKey,
        'X-Goog-FieldMask': FIELD_MASK,
      },
      body: JSON.stringify({ textQuery: query, pageSize: 20, ...(pageToken ? { pageToken } : {}) }),
      signal: AbortSignal.timeout(15_000),
    }).catch((err: Error) => {
      throw new GooglePlacesError(`Places request failed: ${err.message}`, true);
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new GooglePlacesError(
        `Places API ${res.status}: ${text.slice(0, 200)}`,
        res.status === 429 || res.status >= 500,
      );
    }
    const data = (await res.json()) as { places?: GooglePlace[]; nextPageToken?: string };
    return {
      nextPageToken: data.nextPageToken,
      places: (data.places ?? []).map((p) => ({
        placeId: p.id,
        name: p.displayName?.text ?? 'Unknown business',
        category: p.primaryTypeDisplayName?.text ?? null,
        address: p.formattedAddress ?? null,
        phone: p.internationalPhoneNumber ?? p.nationalPhoneNumber ?? null,
        website: p.websiteUri ?? null,
        rating: p.rating ?? null,
        reviewCount: p.userRatingCount ?? null,
        latitude: p.location?.latitude ?? null,
        longitude: p.location?.longitude ?? null,
        businessStatus: p.businessStatus ?? null,
      })),
    };
  }
}
