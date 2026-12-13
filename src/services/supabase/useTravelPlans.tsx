import { useCallback, useState } from "react";
import { supabase } from "@/lib/supabase";
import { getDirections } from "@/utils/googleMaps";
import type { T_TRAVEL_PLAN_ROW, T_TRAVEL_STOP_ROW } from "./travelTypes";

export type T_CREATE_TRAVEL_PLAN_INPUT = {
  title: string;
  start_location: string;
  end_location: string;
  start_lat: number | null;
  start_lng: number | null;
  end_lat: number | null;
  end_lng: number | null;
  departure_date: string | null;
  event_name: string;
};

const STOP_TYPES = [
  "gas",
  "food",
  "rest",
  "lodging",
  "attraction",
] as const;

export function useTravelPlans(userId: string | undefined) {
  const [plans, setPlans] = useState<T_TRAVEL_PLAN_ROW[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!userId) {
      setPlans([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data: rows, error } = await supabase
        .from("travel_plans")
        .select("*")
        .eq("user_id", userId)
        .order("departure_date", { ascending: true });

      if (error) throw error;

      const list = (rows as T_TRAVEL_PLAN_ROW[]) || [];
      const withStops = await Promise.all(
        list.map(async (plan) => {
          const { data: stops } = await supabase
            .from("travel_stops")
            .select("*")
            .eq("travel_plan_id", plan.id)
            .order("stop_order", { ascending: true });
          return {
            ...plan,
            stops: (stops as T_TRAVEL_STOP_ROW[]) || [],
          };
        }),
      );
      setPlans(withStops);
    } catch (e) {
      console.error("Error loading travel plans:", e);
      setPlans([]);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  const createPlan = useCallback(
    async (input: T_CREATE_TRAVEL_PLAN_INPUT) => {
      if (!userId) throw new Error("Not signed in");

      const directions = await getDirections(
        input.start_location,
        input.end_location,
      );

      const departureIso =
        input.departure_date?.trim() || new Date().toISOString();

      const totalMiles =
        directions != null
          ? Math.round(directions.distance * 0.000621371)
          : null;

      const estimatedArrival =
        directions != null
          ? new Date(
              new Date(departureIso).getTime() + directions.duration * 1000,
            ).toISOString()
          : null;

      const { data, error } = await supabase
        .from("travel_plans")
        .insert({
          user_id: userId,
          title: input.title.trim(),
          start_location: input.start_location.trim(),
          start_lat: input.start_lat,
          start_lng: input.start_lng,
          end_location: input.end_location.trim(),
          end_lat: input.end_lat,
          end_lng: input.end_lng,
          departure_date: departureIso,
          event_name: input.event_name.trim() || null,
          travel_status: "planned",
          total_distance_miles: totalMiles,
          estimated_arrival_date: estimatedArrival,
        })
        .select()
        .single();

      if (error) throw error;
      return data as T_TRAVEL_PLAN_ROW;
    },
    [userId],
  );

  const addStop = useCallback(
    async (planId: string, stopType: (typeof STOP_TYPES)[number]) => {
      const plan = plans.find((p) => p.id === planId);
      const nextOrder = (plan?.stops?.length ?? 0) + 1;

      const { error } = await supabase.from("travel_stops").insert({
        travel_plan_id: planId,
        stop_order: nextOrder,
        stop_type: stopType,
        name: `${stopType.charAt(0).toUpperCase() + stopType.slice(1)} stop`,
        estimated_duration_minutes: 30,
      });

      if (error) throw error;
      await refresh();
    },
    [plans, refresh],
  );

  const updateStatus = useCallback(
    async (planId: string, newStatus: string) => {
      const { error } = await supabase
        .from("travel_plans")
        .update({ travel_status: newStatus })
        .eq("id", planId);

      if (error) throw error;
      await refresh();
    },
    [refresh],
  );

  return {
    plans,
    loading,
    refresh,
    createPlan,
    addStop,
    updateStatus,
    stopTypes: STOP_TYPES,
  };
}
