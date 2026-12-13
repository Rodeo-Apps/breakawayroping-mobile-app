/** Rows from `travel_stops` */
export type T_TRAVEL_STOP_ROW = {
  id: string;
  travel_plan_id: string;
  stop_order: number;
  stop_type: string;
  name: string;
  address: string | null;
  estimated_duration_minutes: number;
  notes: string | null;
  cost_estimate_cents: number;
  is_completed: boolean;
};

/** Row from `travel_plans` with nested stops */
export type T_TRAVEL_PLAN_ROW = {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  start_location: string;
  end_location: string;
  start_lat: number | null;
  start_lng: number | null;
  end_lat: number | null;
  end_lng: number | null;
  departure_date: string | null;
  estimated_arrival_date: string | null;
  total_distance_miles: number | null;
  estimated_fuel_cost_cents: number | null;
  event_id: string | null;
  event_name: string | null;
  travel_status: string;
  weather_data: Record<string, unknown> | null;
  stops?: T_TRAVEL_STOP_ROW[];
};
