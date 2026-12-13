import { useCallback } from "react";
import { Platform } from "react-native";
import { supabase } from "@/lib/supabase";
import type {
  T_HAULER_LISTING_INPUT,
  T_HAULER_ROW,
  T_NEW_TRIP_INPUT,
} from "./haulingTypes";

const isLocalImageUri = (uri: string | null | undefined) =>
  !!uri &&
  (uri.startsWith("file") ||
    uri.startsWith("content") ||
    uri.startsWith("ph://") ||
    uri.startsWith("assets-library"));

async function uploadHaulerCover(
  userId: string,
  haulerId: string,
  uri: string,
): Promise<string | null> {
  const rawExt = uri.split(".").pop()?.toLowerCase() || "jpg";
  const ext =
    rawExt === "heic" ? "heic" : rawExt === "jpeg" ? "jpg" : rawExt;
  const mimeByExt: Record<string, string> = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    gif: "image/gif",
    webp: "image/webp",
    heic: "image/heic",
  };
  const contentType = mimeByExt[ext] || "image/jpeg";
  const path = `${userId}/haulers/${haulerId}/cover.${ext}`;
  const formData = new FormData();
  formData.append("file", {
    uri: Platform.OS === "ios" ? uri.replace("file://", "") : uri,
    type: contentType,
    name: `cover.${ext}`,
  } as unknown as Blob);

  const { data, error } = await supabase.storage
    .from("hauler-covers")
    .upload(path, formData, {
      contentType,
      upsert: true,
    });
  if (error) throw error;
  const { data: urlData } = supabase.storage
    .from("hauler-covers")
    .getPublicUrl(data.path);
  return urlData.publicUrl ?? null;
}

function parseDepartureTime(raw: string): string | null {
  const timeStr = raw.trim();
  if (!timeStr) return null;
  const timeRegex = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$/;
  if (!timeRegex.test(timeStr)) return null;
  return timeStr.split(":").length === 2 ? `${timeStr}:00` : timeStr;
}

export const useHaulingMutations = (userId?: string | null) => {
  const postTrip = useCallback(
    async (form: T_NEW_TRIP_INPUT) => {
      if (!userId) throw new Error("Sign in to post a trip.");

      if (
        !form.origin_address.trim() ||
        form.origin_latitude == null ||
        form.origin_longitude == null ||
        !form.destination_address.trim() ||
        form.destination_latitude == null ||
        form.destination_longitude == null ||
        !form.travel_date.trim() ||
        !form.total_spots.trim()
      ) {
        throw new Error(
          "Choose origin and destination from the list, and fill in travel date and spots.",
        );
      }

      const totalSpots = parseInt(form.total_spots, 10);
      if (Number.isNaN(totalSpots) || totalSpots < 1) {
        throw new Error("Enter a valid number of spots.");
      }

      const priceCents = form.price_per_horse.trim()
        ? parseInt(form.price_per_horse, 10) * 100
        : 0;

      const { error } = await supabase.from("transport_trips").insert({
        driver_id: userId,
        origin_address: form.origin_address.trim(),
        origin_latitude: form.origin_latitude,
        origin_longitude: form.origin_longitude,
        origin_google_place_id: form.origin_google_place_id?.trim() || null,
        destination_address: form.destination_address.trim(),
        destination_latitude: form.destination_latitude,
        destination_longitude: form.destination_longitude,
        destination_google_place_id:
          form.destination_google_place_id?.trim() || null,
        origin_city: null,
        origin_state: null,
        destination_city: null,
        destination_state: null,
        travel_date: form.travel_date.trim(),
        departure_time: parseDepartureTime(form.departure_time),
        available_spots: totalSpots,
        total_spots: totalSpots,
        price_per_horse_cents: Number.isNaN(priceCents) ? 0 : priceCents,
        trailer_type: form.trailer_type.trim() || null,
        notes: form.notes.trim() || null,
      });

      if (error) throw error;
    },
    [userId],
  );

  const requestToJoinTrip = useCallback(
    async (tripId: string) => {
      if (!userId) throw new Error("Sign in to request a trip.");

      const { error } = await supabase.from("trip_requests").insert({
        trip_id: tripId,
        requester_id: userId,
        num_horses: 1,
        message: "",
      });

      if (error) {
        if (error.code === "23505") {
          throw new Error("ALREADY_REQUESTED");
        }
        throw error;
      }
    },
    [userId],
  );

  const respondToTripRequest = useCallback(
    async (requestId: string, accept: boolean) => {
      const { error } = await supabase
        .from("trip_requests")
        .update({
          status: accept ? "accepted" : "declined",
          responded_at: new Date().toISOString(),
        })
        .eq("id", requestId);

      if (error) throw error;
    },
    [],
  );

  const saveHaulerListing = useCallback(
    async (
      form: T_HAULER_LISTING_INPUT,
      editing: T_HAULER_ROW | null,
      localCoverUri?: string | null,
    ) => {
      if (!userId) throw new Error("Sign in to save a listing.");
      if (!form.business_name.trim() || !form.address.trim()) {
        throw new Error("Enter business name and address.");
      }

      const serviceStates = form.service_area_states
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const trailerTypes = form.trailer_types
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const capacity = Number(form.capacity) || 1;
      const price =
        form.price_range.trim() === ""
          ? "low"
          : form.price_range.trim();

      const payload = {
        business_name: form.business_name.trim(),
        address: form.address.trim(),
        latitude: form.latitude,
        longitude: form.longitude,
        google_place_id: form.google_place_id?.trim() || null,
        city: null,
        state: null,
        service_area_states: serviceStates,
        trailer_types: trailerTypes,
        capacity,
        price_range: price,
      };

      let haulerId: string;

      if (editing) {
        const { error } = await supabase
          .from("haulers")
          .update(payload)
          .eq("id", editing.id);
        if (error) throw error;
        haulerId = editing.id;
      } else {
        const { data, error } = await supabase
          .from("haulers")
          .insert({
            ...payload,
            is_verified: false,
            average_rating: 0,
            total_reviews: 0,
            is_active: true,
          })
          .select("id")
          .single();
        if (error) throw error;
        if (!data?.id) throw new Error("Could not create listing.");
        haulerId = data.id;
      }

      if (
        localCoverUri &&
        isLocalImageUri(localCoverUri)
      ) {
        const publicUrl = await uploadHaulerCover(
          userId,
          haulerId,
          localCoverUri,
        );
        if (publicUrl) {
          const { error: coverErr } = await supabase
            .from("haulers")
            .update({ cover_image_url: publicUrl })
            .eq("id", haulerId);
          if (coverErr) throw coverErr;
        }
      }
    },
    [userId],
  );

  const deactivateHaulerListing = useCallback(async (haulerId: string) => {
    const { error } = await supabase
      .from("haulers")
      .update({ is_active: false })
      .eq("id", haulerId);
    if (error) throw error;
  }, []);

  return {
    postTrip,
    requestToJoinTrip,
    respondToTripRequest,
    saveHaulerListing,
    deactivateHaulerListing,
  };
};
