/** Row shapes for hauling / transport (public.haulers, transport_trips, trip_requests). */

export type T_HAULER_ROW = {
  id: string;
  business_name: string;
  /** Legacy; prefer `address` for display when set */
  city?: string | null;
  /** Legacy; prefer `address` for display when set */
  state?: string | null;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  google_place_id?: string | null;
  service_area_states: string[];
  is_verified: boolean;
  is_active: boolean;
  trailer_types: string[];
  capacity: number;
  price_range: string;
  average_rating: number;
  total_reviews: number;
  phone_number?: string | null;
  email?: string | null;
  website?: string | null;
  description?: string | null;
  cover_image_url?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type T_PROFILE_MIN = {
  id: string;
  name?: string | null;
  avatar_url?: string | null;
};

export type T_TRANSPORT_TRIP_ROW = {
  id: string;
  driver_id: string;
  /** Legacy; optional when `origin_address` is set */
  origin_city?: string | null;
  /** Legacy; optional when `origin_address` is set */
  origin_state?: string | null;
  /** Legacy; optional when `destination_address` is set */
  destination_city?: string | null;
  /** Legacy; optional when `destination_address` is set */
  destination_state?: string | null;
  origin_address?: string | null;
  origin_latitude?: number | null;
  origin_longitude?: number | null;
  origin_google_place_id?: string | null;
  destination_address?: string | null;
  destination_latitude?: number | null;
  destination_longitude?: number | null;
  destination_google_place_id?: string | null;
  travel_date: string;
  departure_time?: string | null;
  available_spots: number;
  total_spots: number;
  price_per_horse_cents: number;
  trailer_type?: string | null;
  notes?: string | null;
  status: string;
  created_at?: string;
  updated_at?: string;
};

export type T_TRANSPORT_TRIP_WITH_DRIVER = T_TRANSPORT_TRIP_ROW & {
  driver: Pick<T_PROFILE_MIN, "name" | "avatar_url">;
};

export type T_TRIP_REQUEST_ROW = {
  id: string;
  trip_id: string;
  requester_id: string;
  num_horses: number;
  horse_details?: unknown;
  message?: string | null;
  status: string;
  responded_at?: string | null;
  created_at?: string;
};

export type T_MY_TRIP_REQUEST_ITEM = T_TRIP_REQUEST_ROW & {
  requester: { name?: string | null };
};

export type T_MY_TRANSPORT_TRIP = T_TRANSPORT_TRIP_ROW & {
  driver: Pick<T_PROFILE_MIN, "name" | "avatar_url">;
  trip_requests: T_MY_TRIP_REQUEST_ITEM[];
};

export type T_MY_TRIP_REQUEST_WITH_TRIP = T_TRIP_REQUEST_ROW & {
  trip: T_TRANSPORT_TRIP_WITH_DRIVER | null;
};

export type T_NEW_TRIP_INPUT = {
  origin_address: string;
  origin_latitude: number | null;
  origin_longitude: number | null;
  origin_google_place_id: string | null;
  destination_address: string;
  destination_latitude: number | null;
  destination_longitude: number | null;
  destination_google_place_id: string | null;
  travel_date: string;
  departure_time: string;
  total_spots: string;
  price_per_horse: string;
  trailer_type: string;
  notes: string;
};

export type T_HAULER_LISTING_INPUT = {
  business_name: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  google_place_id: string | null;
  service_area_states: string;
  trailer_types: string;
  capacity: string;
  price_range: string;
};
