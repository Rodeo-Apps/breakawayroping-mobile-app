import { useCallback, useState } from "react";
import { supabase } from "@/lib/supabase";
import type {
  T_PROFILE_MIN,
  T_TRANSPORT_TRIP_ROW,
  T_TRANSPORT_TRIP_WITH_DRIVER,
} from "./haulingTypes";

export const useTransportTrips = () => {
  const [trips, setTrips] = useState<T_TRANSPORT_TRIP_WITH_DRIVER[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const today = new Date().toISOString().split("T")[0];
      const { data, error: qError } = await supabase
        .from("transport_trips")
        .select("*")
        .eq("status", "active")
        .gte("travel_date", today)
        .order("travel_date", { ascending: true });

      if (qError) throw qError;

      const rows = (data ?? []) as T_TRANSPORT_TRIP_ROW[];
      const driverIds = [...new Set(rows.map((t) => t.driver_id))];
      let profilesMap: Record<string, Pick<T_PROFILE_MIN, "name" | "avatar_url">> =
        {};

      if (driverIds.length > 0) {
        const { data: profiles } = await supabase
          .from("profiles")
          .select("id, name, avatar_url")
          .in("id", driverIds);

        profilesMap = (profiles ?? []).reduce(
          (acc, p: { id: string; name?: string | null; avatar_url?: string | null }) => {
            acc[p.id] = { name: p.name, avatar_url: p.avatar_url };
            return acc;
          },
          {} as Record<string, Pick<T_PROFILE_MIN, "name" | "avatar_url">>,
        );
      }

      const withDrivers: T_TRANSPORT_TRIP_WITH_DRIVER[] = rows.map((trip) => ({
        ...trip,
        driver: profilesMap[trip.driver_id] ?? {
          name: "Unknown",
          avatar_url: null,
        },
      }));

      setTrips(withDrivers);
    } catch (e: unknown) {
      const msg =
        e && typeof e === "object" && "message" in e
          ? String((e as { message: string }).message)
          : "Failed to load trips.";
      setError(msg);
      setTrips([]);
    } finally {
      setLoading(false);
    }
  }, []);

  return { trips, loading, error, refresh };
};
