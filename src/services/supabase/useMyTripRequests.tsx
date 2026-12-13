import { useCallback, useState } from "react";
import { supabase } from "@/lib/supabase";
import type {
  T_MY_TRIP_REQUEST_WITH_TRIP,
  T_PROFILE_MIN,
  T_TRANSPORT_TRIP_ROW,
  T_TRANSPORT_TRIP_WITH_DRIVER,
} from "./haulingTypes";

export const useMyTripRequests = (requesterId?: string | null) => {
  const [myRequests, setMyRequests] = useState<T_MY_TRIP_REQUEST_WITH_TRIP[]>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!requesterId) {
      setMyRequests([]);
      setLoading(false);
      setError(null);
      return;
    }

    setError(null);
    setLoading(true);
    try {
      const { data, error: qError } = await supabase
        .from("trip_requests")
        .select("*, trip:trip_id(*)")
        .eq("requester_id", requesterId)
        .order("created_at", { ascending: false });

      if (qError) throw qError;

      const raw = (data ?? []) as Array<
        Omit<T_MY_TRIP_REQUEST_WITH_TRIP, "trip"> & {
          trip: T_TRANSPORT_TRIP_ROW | null;
        }
      >;

      const driverIds = [
        ...new Set(
          raw
            .map((r) => r.trip?.driver_id)
            .filter((id): id is string => typeof id === "string" && id.length > 0),
        ),
      ];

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

      const withTrips: T_MY_TRIP_REQUEST_WITH_TRIP[] = raw.map((req) => {
        const t = req.trip;
        if (!t) {
          return { ...req, trip: null };
        }
        const driver = profilesMap[t.driver_id] ?? {
          name: "Unknown",
          avatar_url: null,
        };
        const tripWithDriver: T_TRANSPORT_TRIP_WITH_DRIVER = {
          ...t,
          driver,
        };
        return { ...req, trip: tripWithDriver };
      });

      setMyRequests(withTrips);
    } catch (e: unknown) {
      const msg =
        e && typeof e === "object" && "message" in e
          ? String((e as { message: string }).message)
          : "Failed to load your trip requests.";
      setError(msg);
      setMyRequests([]);
    } finally {
      setLoading(false);
    }
  }, [requesterId]);

  return { myRequests, loading, error, refresh };
};
