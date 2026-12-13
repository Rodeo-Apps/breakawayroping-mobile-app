import type { T_TRANSPORT_TRIP_ROW } from "@/services/supabase/haulingTypes";

/** Display label: prefer stored address, else legacy city + state. */
export function tripEndpointLabel(
  trip: Pick<
    T_TRANSPORT_TRIP_ROW,
    | "origin_address"
    | "origin_city"
    | "origin_state"
    | "destination_address"
    | "destination_city"
    | "destination_state"
  >,
  end: "origin" | "destination",
): string {
  if (end === "origin") {
    const a = trip.origin_address?.trim();
    if (a) return a;
    const c = trip.origin_city?.trim() ?? "";
    const s = trip.origin_state?.trim() ?? "";
    if (c && s) return `${c}, ${s}`;
    return c || s || "—";
  }
  const a = trip.destination_address?.trim();
  if (a) return a;
  const c = trip.destination_city?.trim() ?? "";
  const s = trip.destination_state?.trim() ?? "";
  if (c && s) return `${c}, ${s}`;
  return c || s || "—";
}

export type T_TRIP_COORDS = { latitude: number; longitude: number };

export function tripEndpointCoords(
  trip: Pick<
    T_TRANSPORT_TRIP_ROW,
    | "origin_latitude"
    | "origin_longitude"
    | "destination_latitude"
    | "destination_longitude"
  >,
  end: "origin" | "destination",
): T_TRIP_COORDS | null {
  if (end === "origin") {
    const lat = trip.origin_latitude;
    const lng = trip.origin_longitude;
    if (lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng)) {
      return { latitude: lat, longitude: lng };
    }
    return null;
  }
  const lat = trip.destination_latitude;
  const lng = trip.destination_longitude;
  if (lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng)) {
    return { latitude: lat, longitude: lng };
  }
  return null;
}
