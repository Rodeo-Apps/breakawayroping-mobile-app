import { supabase } from "@/lib/supabase";

export type AppUnits = "imperial" | "metric";

export async function fetchUserUnits(
  userId?: string | null,
): Promise<AppUnits> {
  if (!userId) return "imperial";

  try {
    const { data, error } = await supabase
      .from("user_settings")
      .select("units")
      .eq("user_id", userId)
      .maybeSingle();

    if (error) throw error;
    return data?.units === "metric" ? "metric" : "imperial";
  } catch (error) {
    console.error("Error fetching user units:", error);
    return "imperial";
  }
}

export async function upsertUserUnits(
  userId: string,
  units: AppUnits,
): Promise<boolean> {
  try {
    const { error } = await supabase.from("user_settings").upsert(
      {
        user_id: userId,
        units,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );
    if (error) throw error;
    return true;
  } catch (error) {
    console.error("Error updating user units:", error);
    return false;
  }
}

export function temperatureUnitLabel(units: AppUnits): "°F" | "°C" {
  return units === "metric" ? "°C" : "°F";
}

export function windUnitLabel(units: AppUnits): "mph" | "m/s" {
  return units === "metric" ? "m/s" : "mph";
}
