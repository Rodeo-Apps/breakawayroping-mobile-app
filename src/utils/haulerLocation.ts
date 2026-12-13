import type { T_HAULER_ROW } from "@/services/supabase/haulingTypes";

/** Primary address string for forms (new `address` column, else legacy city/state). */
export function haulerAddressForInput(hauler: T_HAULER_ROW): string {
  const a = hauler.address?.trim();
  if (a) return a;
  return [hauler.city, hauler.state].filter(Boolean).join(", ").trim();
}

/** Display line for directory cards and detail (address preferred, then legacy city/state). */
export function formatHaulerLocation(hauler: T_HAULER_ROW): string {
  const line = haulerAddressForInput(hauler);
  return line || "Location not set";
}
