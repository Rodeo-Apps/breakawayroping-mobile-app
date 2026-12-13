import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";
import { emitBlocksChanged } from "@/utils/feedEvents";

const removeMutualFollows = async (
  currentUserId: string,
  otherUserId: string,
) => {
  await supabase
    .from("follows")
    .delete()
    .or(
      `and(follower_id.eq.${currentUserId},following_id.eq.${otherUserId}),and(follower_id.eq.${otherUserId},following_id.eq.${currentUserId})`,
    );

  await supabase
    .from("user_follows")
    .delete()
    .or(
      `and(follower_id.eq.${currentUserId},following_id.eq.${otherUserId}),and(follower_id.eq.${otherUserId},following_id.eq.${currentUserId})`,
    );
};

export const useBlockedUsers = () => {
  const { profile } = useAuth();
  const [blockedByMe, setBlockedByMe] = useState<string[]>([]);
  const [blockedMe, setBlockedMe] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!profile?.id) {
      setBlockedByMe([]);
      setBlockedMe([]);
      return;
    }

    setLoading(true);
    try {
      const [outgoing, incoming] = await Promise.all([
        supabase
          .from("user_blocks")
          .select("blocked_id")
          .eq("blocker_id", profile.id),
        supabase
          .from("user_blocks")
          .select("blocker_id")
          .eq("blocked_id", profile.id),
      ]);

      if (outgoing.error) throw outgoing.error;
      if (incoming.error) throw incoming.error;

      setBlockedByMe(
        (outgoing.data ?? []).map((row) => String(row.blocked_id)),
      );
      setBlockedMe(
        (incoming.data ?? []).map((row) => String(row.blocker_id)),
      );
    } catch (error) {
      console.error("Failed to load blocked users:", error);
      setBlockedByMe([]);
      setBlockedMe([]);
    } finally {
      setLoading(false);
    }
  }, [profile?.id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const hiddenUserIds = useMemo(() => {
    const set = new Set<string>();
    blockedByMe.forEach((id) => set.add(id));
    blockedMe.forEach((id) => set.add(id));
    return set;
  }, [blockedByMe, blockedMe]);

  const isHidden = useCallback(
    (userId: string | null | undefined) => {
      if (!userId) return false;
      return hiddenUserIds.has(String(userId));
    },
    [hiddenUserIds],
  );

  const isBlockedByMe = useCallback(
    (userId: string | null | undefined) => {
      if (!userId) return false;
      return blockedByMe.includes(String(userId));
    },
    [blockedByMe],
  );

  const blockUser = useCallback(
    async (userId: string) => {
      if (!profile?.id || profile.id === userId) {
        return new Error("Cannot block this user");
      }

      const { error } = await supabase.from("user_blocks").insert({
        blocker_id: profile.id,
        blocked_id: userId,
      });

      if (error) {
        if (error.code === "23505") {
          setBlockedByMe((prev) =>
            prev.includes(userId) ? prev : [...prev, userId],
          );
          emitBlocksChanged();
          return null;
        }
        return error;
      }

      setBlockedByMe((prev) =>
        prev.includes(userId) ? prev : [...prev, userId],
      );
      await removeMutualFollows(profile.id, userId);
      emitBlocksChanged();
      return null;
    },
    [profile?.id],
  );

  const unblockUser = useCallback(
    async (userId: string) => {
      if (!profile?.id) return new Error("Not signed in");

      const { error } = await supabase
        .from("user_blocks")
        .delete()
        .eq("blocker_id", profile.id)
        .eq("blocked_id", userId);

      if (error) return error;

      setBlockedByMe((prev) => prev.filter((id) => id !== userId));
      emitBlocksChanged();
      return null;
    },
    [profile?.id],
  );

  return {
    blockedByMe,
    blockedMe,
    hiddenUserIds,
    loading,
    isHidden,
    isBlockedByMe,
    blockUser,
    unblockUser,
    refresh,
  };
};
