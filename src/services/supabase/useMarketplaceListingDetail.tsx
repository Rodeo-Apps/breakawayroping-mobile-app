import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { T_MARKETPLACE_LISTING } from "./marketplaceTypes";

const parseListingCoord = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

export const useMarketplaceListingDetail = (
  listingId: string | undefined,
  viewerUserId: string | undefined,
) => {
  const [listing, setListing] = useState<T_MARKETPLACE_LISTING | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!listingId) {
      setListing(null);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const { data: row, error: qErr } = await supabase
        .from("marketplace_listings")
        .select("*")
        .eq("id", listingId)
        .maybeSingle();

      if (qErr) throw qErr;
      if (!row) {
        setListing(null);
        setError("Listing not found.");
        return;
      }

      const sellerId = row.user_id as string;

      const { data: profileRow } = await supabase
        .from("profiles")
        .select("id, name, avatar_url")
        .eq("id", sellerId)
        .maybeSingle();

      const profile = profileRow
        ? {
            id: profileRow.id,
            name: profileRow.name,
            avatar_url: profileRow.avatar_url,
          }
        : null;

      let photos: { photo_url: string }[] = [];
      try {
        const { data: photoRows } = await supabase
          .from("listing_photos")
          .select("photo_url, sort_order")
          .eq("listing_id", listingId)
          .order("sort_order", { ascending: true });
        photos = (photoRows || []).map((p: { photo_url: string }) => ({
          photo_url: p.photo_url,
        }));
      } catch {
        photos = [];
      }

      let isSaved = false;
      if (viewerUserId) {
        try {
          const { data: saveRow } = await supabase
            .from("listing_saves")
            .select("listing_id")
            .eq("user_id", viewerUserId)
            .eq("listing_id", listingId)
            .maybeSingle();
          isSaved = !!saveRow;
        } catch {
          isSaved = false;
        }
      }

      const merged: T_MARKETPLACE_LISTING = {
        id: row.id,
        user_id: row.user_id,
        title: row.title,
        description: row.description,
        category: row.category,
        price: Number(row.price),
        condition: row.condition,
        location_city: row.location_city,
        location_state: row.location_state,
        location_address: row.location_address ?? null,
        latitude: parseListingCoord(row.latitude),
        longitude: parseListingCoord(row.longitude),
        contact_phone: !!row.contact_phone,
        contact_email: !!row.contact_email,
        contact_message: !!row.contact_message,
        payment_type: row.payment_type === "stripe" ? "stripe" : "arrange_yourself",
        fee_split: !!row.fee_split,
        payment_handles: row.payment_handles ?? null,
        accepts_cash: !!row.accepts_cash,
        expires_at: row.expires_at ?? null,
        status: row.status,
        views_count: row.views_count ?? 0,
        inquiries_count: row.inquiries_count ?? 0,
        created_at: row.created_at,
        profile,
        photos,
        is_saved: isSaved,
      };

      setListing(merged);
    } catch (e: unknown) {
      setListing(null);
      setError(
        e && typeof e === "object" && "message" in e
          ? String((e as { message: string }).message)
          : "Failed to load listing.",
      );
    } finally {
      setLoading(false);
    }
  }, [listingId, viewerUserId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { listing, loading, error, refresh };
};
