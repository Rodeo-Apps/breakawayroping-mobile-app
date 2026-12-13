import { useCallback, useState } from "react";
import { supabase } from "@/lib/supabase";
import type {
  T_MY_TRANSPORT_TRIP,
  T_MY_TRIP_REQUEST_ITEM,
  T_PROFILE_MIN,
  T_TRANSPORT_TRIP_ROW,
  T_TRIP_REQUEST_ROW,
} from "./haulingTypes";

export const useMyTransportTrips = (driverId?: string | null) => {
  const [myTrips, setMyTrips] = useState<T_MY_TRANSPORT_TRIP[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!driverId) {
      setMyTrips([]);
      setLoading(false);
      setError(null);
      return;
    }

    setError(null);
    setLoading(true);
    try {
      const { data, error: qError } = await supabase
        .from("transport_trips")
        .select(
          `
          *,
          trip_requests(
            id,
            requester_id,
            num_horses,
            status
          )
        `,
        )
        .eq("driver_id", driverId)
        .order("travel_date", { ascending: true });

      if (qError) throw qError;

      const rows = (data ?? []) as (T_TRANSPORT_TRIP_ROW & {
        trip_requests?: T_TRIP_REQUEST_ROW[];
      })[];

      const requesterIds = new Set<string>();
      rows.forEach((trip) => {
        (trip.trip_requests ?? []).forEach((req) => {
          if (req.requester_id) requesterIds.add(req.requester_id);
        });
      });

      let profilesMap: Record<string, { name?: string | null }> = {};
      if (requesterIds.size > 0) {
        const { data: profiles } = await supabase
          .from("profiles")
          .select("id, name")
          .in("id", Array.from(requesterIds));

        profilesMap = (profiles ?? []).reduce(
          (acc, p: { id: string; name?: string | null }) => {
            acc[p.id] = { name: p.name };
            return acc;
          },
          {} as Record<string, { name?: string | null }>,
        );
      }

      const { data: me } = await supabase
        .from("profiles")
        .select("id, name, avatar_url")
        .eq("id", driverId)
        .maybeSingle();

      const selfProfile: Pick<T_PROFILE_MIN, "name" | "avatar_url"> = {
        name: me?.name ?? "You",
        avatar_url: me?.avatar_url ?? null,
      };

      const enriched: T_MY_TRANSPORT_TRIP[] = rows.map((trip) => ({
        ...trip,
        driver: selfProfile,
        trip_requests: (trip.trip_requests ?? []).map((req) => ({
          ...req,
          requester: profilesMap[req.requester_id] ?? { name: "Unknown" },
        })) as T_MY_TRIP_REQUEST_ITEM[],
      }));

      setMyTrips(enriched);
    } catch (e: unknown) {
      const msg =
        e && typeof e === "object" && "message" in e
          ? String((e as { message: string }).message)
          : "Failed to load your trips.";
      setError(msg);
      setMyTrips([]);
    } finally {
      setLoading(false);
    }
  }, [driverId]);

  return { myTrips, loading, error, refresh };
};
