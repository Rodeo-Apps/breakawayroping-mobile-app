import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type {
  T_MARKETPLACE_CATEGORY,
  T_MARKETPLACE_LISTING,
  T_MARKETPLACE_SORT,
  T_MARKETPLACE_VIEW,
} from "./marketplaceTypes";

const isMissingTableError = (error: unknown) =>
  (error as { code?: string })?.code === "PGRST205";

const parseListingCoord = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

export const useMarketplaceListings = (
  userId: string | undefined,
  view: T_MARKETPLACE_VIEW,
  category: T_MARKETPLACE_CATEGORY,
  sort: T_MARKETPLACE_SORT,
) => {
  const [listings, setListings] = useState<T_MARKETPLACE_LISTING[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async ({ showLoader = true }: { showLoader?: boolean } = {}) => {
      if (view !== "browse" && !userId) {
        setListings([]);
        setLoading(false);
        return;
      }

      try {
        if (showLoader) setLoading(true);
        setError(null);

        let query = supabase.from("marketplace_listings").select("*");

        if (view === "browse") {
          query = query.eq("status", "active");
        } else if (view === "my_listings") {
          query = query.eq("user_id", userId!);
        } else if (view === "saved") {
          const { data: savedRows, error: saveErr } = await supabase
            .from("listing_saves")
            .select("listing_id")
            .eq("user_id", userId!);
          if (saveErr) {
            if (isMissingTableError(saveErr)) {
              setListings([]);
              return;
            }
            throw saveErr;
          }
          const ids = (savedRows || []).map((r: { listing_id: string }) => r.listing_id);
          if (ids.length === 0) {
            setListings([]);
            return;
          }
          query = query.eq("status", "active").in("id", ids);
        }

        if (category !== "all") {
          query = query.eq("category", category);
        }

        if (sort === "newest") {
          query = query.order("created_at", { ascending: false });
        } else if (sort === "price_low") {
          query = query.order("price", { ascending: true });
        } else {
          query = query.order("price", { ascending: false });
        }

        const { data, error: qError } = await query;
        if (qError) {
          if (isMissingTableError(qError)) {
            setListings([]);
            return;
          }
          throw qError;
        }

        const rows = Array.isArray(data) ? data : [];
        if (rows.length === 0) {
          setListings([]);
          return;
        }

        const listingIds = rows.map((l: { id: string }) => l.id);
        const sellerIds = [...new Set(rows.map((l: { user_id: string }) => l.user_id))];

        const profilesMap: Record<string, T_MARKETPLACE_LISTING["profile"]> = {};
        if (sellerIds.length > 0) {
          const { data: profiles } = await supabase
            .from("profiles")
            .select("id, name, avatar_url")
            .in("id", sellerIds);
          (profiles || []).forEach((p: { id: string; name: string | null; avatar_url?: string | null }) => {
            profilesMap[p.id] = { id: p.id, name: p.name, avatar_url: p.avatar_url };
          });
        }

        const photosMap: Record<string, { photo_url: string }[]> = {};
        try {
          const { data: photos } = await supabase
            .from("listing_photos")
            .select("listing_id, photo_url, sort_order")
            .in("listing_id", listingIds)
            .order("sort_order", { ascending: true });
          (photos || []).forEach((p: { listing_id: string; photo_url: string }) => {
            if (!photosMap[p.listing_id]) photosMap[p.listing_id] = [];
            photosMap[p.listing_id].push({ photo_url: p.photo_url });
          });
        } catch {
          /* table may be missing */
        }

        let savedSet = new Set<string>();
        if (userId) {
          try {
            const { data: saves } = await supabase
              .from("listing_saves")
              .select("listing_id")
              .eq("user_id", userId)
              .in("listing_id", listingIds);
            (saves || []).forEach((s: { listing_id: string }) => savedSet.add(s.listing_id));
          } catch {
            savedSet = new Set();
          }
        }

        const merged: T_MARKETPLACE_LISTING[] = rows.map((row: any) => ({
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
          profile: profilesMap[row.user_id] ?? null,
          photos: photosMap[row.id] ?? [],
          is_saved: savedSet.has(row.id),
        }));

        setListings(merged);
      } catch (e: unknown) {
        setListings([]);
        setError(
          typeof (e as Error)?.message === "string"
            ? (e as Error).message
            : "Failed to load listings",
        );
      } finally {
        setLoading(false);
      }
    },
    [userId, view, category, sort],
  );

  useEffect(() => {
    void load({ showLoader: true });
  }, [load]);

  const toggleSaveListing = useCallback(
    async (listingId: string, currentlySaved: boolean) => {
      if (!userId) return;
      try {
        if (currentlySaved) {
          const { error } = await supabase
            .from("listing_saves")
            .delete()
            .eq("listing_id", listingId)
            .eq("user_id", userId);
          if (error) throw error;
        } else {
          const { error } = await supabase.from("listing_saves").insert({
            listing_id: listingId,
            user_id: userId,
          });
          if (error) throw error;
        }
        await load({ showLoader: false });
      } catch (err) {
        throw err;
      }
    },
    [userId, load],
  );

  const refresh = useCallback(() => load({ showLoader: false }), [load]);

  return {
    listings,
    loading,
    error,
    refresh,
    reload: load,
    toggleSaveListing,
  };
};
