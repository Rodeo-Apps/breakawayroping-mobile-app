import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { T_TRAINER_LIST_ROW, T_TRAINER_SERVICE_ROW } from "./trainerTypes";

export type T_TRAINER_SORT = "rating" | "price_low" | "price_high";

export type T_REGISTER_TRAINER = {
  business_name: string;
  bio: string;
  training_philosophy: string;
  specialties: string[];
  years_experience: number;
  location_city: string;
  location_state: string;
  hourly_rate: number | null;
  accepts_beginners: boolean;
};

export function useTrainerDirectory(userId: string | undefined) {
  const [trainers, setTrainers] = useState<T_TRAINER_LIST_ROW[]>([]);
  const [sortBy, setSortBy] = useState<T_TRAINER_SORT>("rating");
  const [loading, setLoading] = useState(true);
  const [isTrainer, setIsTrainer] = useState(false);

  const checkTrainer = useCallback(async () => {
    if (!userId) {
      setIsTrainer(false);
      return;
    }
    const { data } = await supabase
      .from("trainers")
      .select("id")
      .eq("user_id", userId)
      .maybeSingle();
    setIsTrainer(!!data);
  }, [userId]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      let query = supabase.from("trainers").select("*").eq("is_active", true);

      if (sortBy === "rating") {
        query = query.order("rating", { ascending: false });
      } else if (sortBy === "price_low") {
        query = query.order("hourly_rate", {
          ascending: true,
          nullsFirst: false,
        });
      } else {
        query = query.order("hourly_rate", {
          ascending: false,
          nullsFirst: false,
        });
      }

      const { data: rows, error } = await query;
      if (error) throw error;

      const list = (rows as T_TRAINER_LIST_ROW[]) ?? [];
      const trainerIds = list.map((t) => t.id);

      const ownerIds = [
        ...new Set(list.map((t) => t.user_id).filter(Boolean)),
      ] as string[];

      let profileByUserId: Record<
        string,
        { name: string | null; avatar_url?: string | null }
      > = {};

      if (ownerIds.length > 0) {
        const { data: profs, error: pErr } = await supabase
          .from("profiles")
          .select("id, name, avatar_url")
          .in("id", ownerIds);

        if (pErr) {
          console.warn("Trainer profiles load:", pErr.message);
        } else if (profs) {
          profileByUserId = Object.fromEntries(
            profs.map((p) => [
              p.id,
              { name: p.name ?? null, avatar_url: p.avatar_url },
            ]),
          );
        }
      }

      const servicesByTrainerId: Record<string, T_TRAINER_SERVICE_ROW[]> = {};
      if (trainerIds.length > 0) {
        const { data: svcRows, error: sErr } = await supabase
          .from("trainer_services")
          .select("*")
          .in("trainer_id", trainerIds);

        if (sErr) {
          console.warn("Trainer services load:", sErr.message);
        } else if (svcRows) {
          for (const s of svcRows as T_TRAINER_SERVICE_ROW[]) {
            const tid = s.trainer_id;
            if (!tid) continue;
            if (!servicesByTrainerId[tid]) servicesByTrainerId[tid] = [];
            servicesByTrainerId[tid].push(s);
          }
        }
      }

      const merged: T_TRAINER_LIST_ROW[] = list.map((t) => ({
        ...t,
        profiles: profileByUserId[t.user_id] ?? null,
        trainer_services: servicesByTrainerId[t.id] ?? [],
      }));

      setTrainers(merged);
      await checkTrainer();
    } catch (e) {
      console.error("Error loading trainers:", e);
      setTrainers([]);
    } finally {
      setLoading(false);
    }
  }, [sortBy, checkTrainer]);

  const registerTrainer = useCallback(
    async (payload: T_REGISTER_TRAINER) => {
      if (!userId) throw new Error("Not signed in");
      const hr = payload.hourly_rate;
      const { error } = await supabase.from("trainers").insert({
        user_id: userId,
        business_name: payload.business_name.trim(),
        bio: payload.bio.trim(),
        training_philosophy: payload.training_philosophy.trim(),
        specialties: payload.specialties,
        years_experience: payload.years_experience,
        location_city: payload.location_city.trim(),
        location_state: payload.location_state.trim(),
        hourly_rate: hr,
        price_min: hr,
        price_max: hr,
        accepts_beginners: payload.accepts_beginners,
        certifications: [],
      });
      if (error) throw error;
      await refresh();
    },
    [userId, refresh],
  );

  useEffect(() => {
    void refresh();
  }, [sortBy, userId]);

  return {
    trainers,
    loading,
    sortBy,
    setSortBy,
    refresh,
    isTrainer,
    registerTrainer,
  };
}
