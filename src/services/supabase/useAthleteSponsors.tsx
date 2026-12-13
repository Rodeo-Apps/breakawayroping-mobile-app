import { useCallback, useEffect, useState } from "react";
import { DeviceEventEmitter } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";
import { showAlert } from "@/utils/toast";
import type { T_ATHLETE_SPONSOR } from "./athleteSponsorTypes";

const ATHLETE_SPONSORS_CHANGED = "athlete_sponsors_changed";

export function emitAthleteSponsorsChanged() {
  DeviceEventEmitter.emit(ATHLETE_SPONSORS_CHANGED);
}

async function uploadSponsorLogo(userId: string, uri: string): Promise<string> {
  const ext = uri.split(".").pop()?.toLowerCase() || "jpg";
  const safeExt = ["jpg", "jpeg", "png", "gif", "webp"].includes(ext) ? ext : "jpg";
  const filePath = `${userId}/${Date.now()}.${safeExt}`;
  const response = await fetch(uri);
  const blob = await response.blob();
  const arrayBuffer = await new Response(blob).arrayBuffer();
  const contentType =
    safeExt === "png"
      ? "image/png"
      : safeExt === "webp"
        ? "image/webp"
        : safeExt === "gif"
          ? "image/gif"
          : "image/jpeg";
  const { error } = await supabase.storage
    .from("sponsor-logos")
    .upload(filePath, arrayBuffer, { contentType, upsert: true });
  if (error) throw error;
  const { data } = supabase.storage.from("sponsor-logos").getPublicUrl(filePath);
  return data.publicUrl;
}

export function useAthleteSponsors(athleteId?: string) {
  const { profile } = useAuth();
  const [sponsors, setSponsors] = useState<T_ATHLETE_SPONSOR[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!athleteId) {
      setSponsors([]);
      return;
    }
    if (!silent) setLoading(true);
    try {
      const { data, error } = await supabase
        .from("athlete_sponsors")
        .select("*")
        .eq("athlete_id", athleteId)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });
      if (error) throw error;
      setSponsors((data as T_ATHLETE_SPONSOR[]) ?? []);
    } catch (error) {
      console.error("useAthleteSponsors load", error);
      setSponsors([]);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [athleteId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(ATHLETE_SPONSORS_CHANGED, () => {
      void load(true);
    });
    return () => sub.remove();
  }, [load]);

  const pickLogo = useCallback(async (): Promise<string | null> => {
    if (!profile?.id) return null;
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      showAlert("Allow photo library access to add a logo.", "warning");
      return null;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (result.canceled || !result.assets[0]) return null;
    return uploadSponsorLogo(profile.id, result.assets[0].uri);
  }, [profile?.id]);

  const saveSponsor = useCallback(
    async (input: {
      id?: string;
      sponsor_name: string;
      description?: string;
      website_url?: string;
      logo_url?: string | null;
    }) => {
      if (!profile?.id) throw new Error("Not signed in.");
      const payload = {
        athlete_id: profile.id,
        sponsor_name: input.sponsor_name.trim(),
        description: input.description?.trim() || null,
        website_url: input.website_url?.trim() || null,
        logo_url: input.logo_url || null,
      };
      if (input.id) {
        const { error } = await supabase
          .from("athlete_sponsors")
          .update(payload)
          .eq("id", input.id)
          .eq("athlete_id", profile.id);
        if (error) throw error;
      } else {
        const nextOrder =
          sponsors.reduce((max, row) => Math.max(max, row.sort_order), -1) + 1;
        const { error } = await supabase.from("athlete_sponsors").insert({
          ...payload,
          sort_order: nextOrder,
        });
        if (error) throw error;
      }
      emitAthleteSponsorsChanged();
      await load(true);
    },
    [load, profile?.id, sponsors],
  );

  const deleteSponsor = useCallback(
    async (id: string) => {
      if (!profile?.id) return;
      const { error } = await supabase
        .from("athlete_sponsors")
        .delete()
        .eq("id", id)
        .eq("athlete_id", profile.id);
      if (error) throw error;
      emitAthleteSponsorsChanged();
      await load(true);
    },
    [load, profile?.id],
  );

  const moveSponsor = useCallback(
    async (id: string, direction: "up" | "down") => {
      const index = sponsors.findIndex((row) => row.id === id);
      if (index < 0) return;
      const swapIndex = direction === "up" ? index - 1 : index + 1;
      if (swapIndex < 0 || swapIndex >= sponsors.length) return;
      const a = sponsors[index];
      const b = sponsors[swapIndex];
      await Promise.all([
        supabase
          .from("athlete_sponsors")
          .update({ sort_order: b.sort_order })
          .eq("id", a.id),
        supabase
          .from("athlete_sponsors")
          .update({ sort_order: a.sort_order })
          .eq("id", b.id),
      ]);
      emitAthleteSponsorsChanged();
      await load(true);
    },
    [load, sponsors],
  );

  return {
    sponsors,
    loading,
    refresh: load,
    pickLogo,
    saveSponsor,
    deleteSponsor,
    moveSponsor,
  };
}
