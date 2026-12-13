import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useBlockedUsersContext } from "@/provider/BlockedUsersProvider";
import { filterByUserId } from "@/utils/blockFilter";

export type T_FOLLOW_LIST_USER = {
  id: string;
  name: string | null;
  username: string | null;
  avatar_url: string | null;
};

function resolveAvatarUri(rawAvatar?: string | null): string | null {
  if (!rawAvatar) return null;
  if (rawAvatar.startsWith("http://") || rawAvatar.startsWith("https://")) {
    return rawAvatar;
  }
  const { data } = supabase.storage.from("avatars").getPublicUrl(rawAvatar);
  return data?.publicUrl || null;
}

async function fetchFollowerIds(targetUserId: string): Promise<string[]> {
  const primary = await supabase
    .from("follows")
    .select("follower_id")
    .eq("following_id", targetUserId);

  if (!primary.error) {
    return (primary.data ?? []).map(
      (r: { follower_id: string }) => r.follower_id,
    );
  }

  const fallback = await supabase
    .from("user_follows")
    .select("follower_id")
    .eq("following_id", targetUserId);

  if (fallback.error) return [];
  return (fallback.data ?? []).map(
    (r: { follower_id: string }) => r.follower_id,
  );
}

async function fetchFollowingIds(viewerUserId: string): Promise<string[]> {
  const primary = await supabase
    .from("follows")
    .select("following_id")
    .eq("follower_id", viewerUserId);

  if (!primary.error) {
    return (primary.data ?? []).map(
      (r: { following_id: string }) => r.following_id,
    );
  }

  const fallback = await supabase
    .from("user_follows")
    .select("following_id")
    .eq("follower_id", viewerUserId);

  if (fallback.error) return [];
  return (fallback.data ?? []).map(
    (r: { following_id: string }) => r.following_id,
  );
}

export function useFollowList(
  ownerUserId: string | undefined,
  kind: "followers" | "following",
) {
  const { isHidden } = useBlockedUsersContext();
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<T_FOLLOW_LIST_USER[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!ownerUserId) {
      setUsers([]);
      setError(null);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError(null);

      const ids =
        kind === "followers"
          ? await fetchFollowerIds(ownerUserId)
          : await fetchFollowingIds(ownerUserId);

      const unique = [...new Set(ids)];
      if (unique.length === 0) {
        setUsers([]);
        return;
      }

      const { data: profiles, error: profilesError } = await supabase
        .from("profiles")
        .select("id, name, username, avatar_url")
        .in("id", unique);

      if (profilesError) throw profilesError;

      const rows = (profiles ?? []) as T_FOLLOW_LIST_USER[];
      rows.sort((a, b) =>
        (a.name || a.username || "").localeCompare(
          b.name || b.username || "",
          undefined,
          { sensitivity: "base" },
        ),
      );

      setUsers(filterByUserId(rows, (row) => row.id, isHidden));
    } catch (e: unknown) {
      const msg =
        e && typeof e === "object" && "message" in e
          ? String((e as { message?: string }).message)
          : "Could not load list";
      setUsers([]);
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [isHidden, ownerUserId, kind]);

  useEffect(() => {
    void load();
  }, [load]);

  return {
    loading,
    users,
    error,
    refresh: load,
    resolveAvatarUri,
  };
}
