/** Arena row from public.arenas — used by finder + maps */
export type T_ARENA_ROW = {
  id: string;
  name: string;
  address: string;
  owner_id?: string | null;
  city: string;
  state: string;
  zip: string;
  phone: string | null;
  email: string | null;
  website: string | null;
  hours: Record<string, unknown> | null;
  arena_type: string;
  amenities: string[];
  pricing: Record<string, unknown> | null;
  rating: number;
  review_count: number;
  photos: string[];
  is_active: boolean;
  description: string | null;
  latitude: number | null;
  longitude: number | null;
};
