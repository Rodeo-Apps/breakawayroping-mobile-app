import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";
import { useBlockedUsersContext } from "@/provider/BlockedUsersProvider";
import { filterFeedItems } from "@/utils/blockFilter";
import { onBlocksChanged } from "@/utils/feedEvents";
import { enrichFeedWithSharedPosts } from "./enrichFeedWithSharedPosts";
import type { T_FEED_ITEM } from "./types";

export function useVideoReelsFeed(initialPostId: string | undefined) {
  const { profile } = useAuth();
  const { isHidden } = useBlockedUsersContext();
  const [items, setItems] = useState<T_FEED_ITEM[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const { data, error: qErr } = await supabase
        .from("posts")
        .select("*")
        .eq("post_type", "video")
        .order("created_at", { ascending: false })
        .limit(100);

      if (qErr) throw qErr;

      let list = await enrichFeedWithSharedPosts(
        (data ?? []) as any[],
        profile?.id,
      );
      list = list.filter(
        (row) =>
          row.post_type === "video" &&
          Array.isArray(row.media_urls) &&
          row.media_urls.length > 0,
      );

      if (initialPostId && !list.some((r) => r.id === initialPostId)) {
        const { data: one, error: oneErr } = await supabase
          .from("posts")
          .select("*")
          .eq("id", initialPostId)
          .maybeSingle();
        if (!oneErr && one) {
          const enriched = await enrichFeedWithSharedPosts(
            [one as any],
            profile?.id,
          );
          const row = enriched[0];
          if (
            row &&
            row.post_type === "video" &&
            row.media_urls?.length
          ) {
            list = [row, ...list.filter((r) => r.id !== row.id)];
          }
        }
      }

      setItems(filterFeedItems(list, isHidden));
    } catch (e: unknown) {
      const msg =
        e && typeof e === "object" && "message" in e
          ? String((e as { message?: string }).message)
          : "Could not load videos";
      setItems([]);
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [initialPostId, isHidden, profile?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const sub = onBlocksChanged(() => {
      void load();
    });
    return () => sub.remove();
  }, [load]);

  return { items, loading, error, refresh: load };
}
