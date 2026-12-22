export interface PlaceResult {
  placeId: string;
  name: string;
  category?: string | null;
  address?: string | null;
  phone?: string | null;
  website?: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  businessStatus?: string | null;
}

export interface SearchPage {
  places: PlaceResult[];
  nextPageToken?: string;
}

export interface PlacesProvider {
  readonly name: string;
  searchText(query: string, pageToken?: string): Promise<SearchPage>;
}
