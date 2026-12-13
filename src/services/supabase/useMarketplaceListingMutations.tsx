import { useCallback, useState } from "react";
import { Platform } from "react-native";
import { supabase } from "@/lib/supabase";
import type { T_CREATE_MARKETPLACE_LISTING_INPUT } from "./marketplaceTypes";

/** PostgREST / DB missing marketplace geo columns (migration 070 not applied) */
const isMarketplaceGeoColumnError = (error: unknown) => {
  const code = (error as { code?: string })?.code;
  const msg = String((error as { message?: string })?.message ?? "");
  return (
    code === "PGRST204" ||
    code === "42703" ||
    /latitude|longitude|location_address|schema cache/i.test(msg)
  );
};

const uploadListingPhotoFromUri = async (
  userId: string,
  uri: string,
): Promise<string | null> => {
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
  const path = `${userId}/listings/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
  const formData = new FormData();
  formData.append("file", {
    uri: Platform.OS === "ios" ? uri.replace("file://", "") : uri,
    type: contentType,
    name: path.split("/").pop() || "photo.jpg",
  } as unknown as Blob);

  const { data, error } = await supabase.storage
    .from("listing-photos")
    .upload(path, formData, {
      contentType,
      upsert: false,
    });
  if (error) throw error;
  const { data: urlData } = supabase.storage.from("listing-photos").getPublicUrl(data.path);
  return urlData.publicUrl ?? null;
};

export const recordListingView = async (listingId: string) => {
  try {
    await supabase.rpc("increment_listing_views", { listing_id: listingId });
  } catch {
    /* optional RPC */
  }
};

export const recordListingInquiry = async (listingId: string) => {
  try {
    await supabase.rpc("increment_listing_inquiries", { listing_id: listingId });
  } catch {
    /* optional RPC */
  }
};

export const useMarketplaceListingMutations = (userId: string | undefined) => {
  const [submitting, setSubmitting] = useState(false);

  const createListing = useCallback(
    async (input: T_CREATE_MARKETPLACE_LISTING_INPUT, photoUris: string[]) => {
      if (!userId) throw new Error("You must be signed in.");
      setSubmitting(true);
      try {
        const urls: string[] = [];
        for (const uri of photoUris) {
          const url = await uploadListingPhotoFromUri(userId, uri);
          if (url) urls.push(url);
        }

        const fullRow = {
          user_id: userId,
          title: input.title.trim(),
          description: input.description.trim(),
          category: input.category,
          price: input.price,
          condition: input.condition?.trim() || null,
          location_address: input.location_address?.trim() || null,
          latitude:
            typeof input.latitude === "number" && Number.isFinite(input.latitude)
              ? input.latitude
              : null,
          longitude:
            typeof input.longitude === "number" && Number.isFinite(input.longitude)
              ? input.longitude
              : null,
          location_city: null as string | null,
          location_state: null as string | null,
          contact_phone: input.contact_phone,
          contact_email: input.contact_email,
          contact_message: input.contact_message,
          payment_type: input.payment_type,
          fee_split: input.payment_type === "stripe" ? input.fee_split : false,
          payment_handles:
            input.payment_type === "arrange_yourself"
              ? input.payment_handles ?? null
              : null,
          accepts_cash:
            input.payment_type === "arrange_yourself" ? input.accepts_cash : false,
          status: "active" as const,
        };

        const first = await supabase
          .from("marketplace_listings")
          .insert(fullRow)
          .select("id")
          .single();
        let inserted = first.data as { id: string } | null;
        let insError = first.error;

        if (insError && isMarketplaceGeoColumnError(insError)) {
          const legacyRow = {
            user_id: fullRow.user_id,
            title: fullRow.title,
            description: fullRow.description,
            category: fullRow.category,
            price: fullRow.price,
            condition: fullRow.condition,
            location_city: null as string | null,
            location_state: null as string | null,
            contact_phone: fullRow.contact_phone,
            contact_email: fullRow.contact_email,
            contact_message: fullRow.contact_message,
            payment_type: fullRow.payment_type,
            fee_split: fullRow.fee_split,
            payment_handles: fullRow.payment_handles,
            accepts_cash: fullRow.accepts_cash,
            status: "active" as const,
          };
          const second = await supabase
            .from("marketplace_listings")
            .insert(legacyRow)
            .select("id")
            .single();
          inserted = second.data as { id: string } | null;
          insError = second.error;
        }

        if (insError) throw insError;

        if (inserted?.id && urls.length > 0) {
          const { error: phError } = await supabase.from("listing_photos").insert(
            urls.map((photo_url, i) => ({
              listing_id: inserted.id,
              photo_url,
              sort_order: i,
            })),
          );
          if (phError) throw phError;
        }

        return inserted?.id as string;
      } finally {
        setSubmitting(false);
      }
    },
    [userId],
  );

  const markListingSold = useCallback(async (listingId: string) => {
    const { error } = await supabase
      .from("marketplace_listings")
      .update({ status: "sold", sold_at: new Date().toISOString() })
      .eq("id", listingId);
    if (error) throw error;
  }, []);

  const deleteListing = useCallback(async (listingId: string) => {
    const { error } = await supabase.from("marketplace_listings").delete().eq("id", listingId);
    if (error) throw error;
  }, []);

  /** Extend a listing's expiry by 60 days (and reactivate if it had lapsed). */
  const renewListing = useCallback(async (listingId: string) => {
    const newExpiry = new Date(
      Date.now() + 60 * 24 * 60 * 60 * 1000,
    ).toISOString();
    const { error } = await supabase
      .from("marketplace_listings")
      .update({
        expires_at: newExpiry,
        status: "active",
        updated_at: new Date().toISOString(),
      })
      .eq("id", listingId);
    // Gracefully ignore if the expires_at column hasn't been migrated yet.
    if (error && !isMarketplaceGeoColumnError(error)) throw error;
  }, []);

  return {
    submitting,
    createListing,
    markListingSold,
    deleteListing,
    renewListing,
  };
};
