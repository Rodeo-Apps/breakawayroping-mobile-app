import type { T_TRANSPORT_TRIP_WITH_DRIVER } from "@/services/supabase/haulingTypes";

export type T_TRANSPORT_TRIP_CARD = {
  trip: T_TRANSPORT_TRIP_WITH_DRIVER;
  showRequestButton: boolean;
  onRequestToJoin?: () => void;
  onDirections: () => void;
};
