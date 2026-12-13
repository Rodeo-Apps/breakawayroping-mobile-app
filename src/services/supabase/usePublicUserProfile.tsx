import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";
import { useBlockedUsersContext } from "@/provider/BlockedUsersProvider";
import { filterFeedItems } from "@/utils/blockFilter";
import { enrichFeedWithSharedPosts } from "./enrichFeedWithSharedPosts";
import type { T_FEED_ITEM } from "./types";

export type T_PUBLIC_PROFILE_ROW = {
  id: string;
  name: string | null;
  username: string | null;
  bio: string | null;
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

async function loadFollowCountsForUser(userId: string) {
  const followersRes = await supabase
    .from("follows")
    .select("id", { count: "exact", head: true })
    .eq("following_id", userId);
  const followingRes = await supabase
    .from("follows")
    .select("id", { count: "exact", head: true })
    .eq("follower_id", userId);

  if (!followersRes.error && !followingRes.error) {
    return {
      followers: followersRes.count ?? 0,
      following: followingRes.count ?? 0,
    };
  }

  const fbFollowers = await supabase
    .from("user_follows")
    .select("id", { count: "exact", head: true })
    .eq("following_id", userId);
  const fbFollowing = await supabase
    .from("user_follows")
    .select("id", { count: "exact", head: true })
    .eq("follower_id", userId);

  return {
    followers: fbFollowers.count ?? 0,
    following: fbFollowing.count ?? 0,
  };
}

async function checkIsFollowing(
  viewerId: string,
  targetId: string,
): Promise<boolean> {
  const r1 = await supabase
    .from("follows")
    .select("id")
    .eq("follower_id", viewerId)
    .eq("following_id", targetId)
    .maybeSingle();
  if (!r1.error && r1.data) return true;

  const r2 = await supabase
    .from("user_follows")
    .select("id")
    .eq("follower_id", viewerId)
    .eq("following_id", targetId)
    .maybeSingle();
  return !!r2.data && !r2.error;
}

export function usePublicUserProfile(userId: string | undefined) {
  const { profile: viewer } = useAuth();
  const { isHidden, isBlockedByMe } = useBlockedUsersContext();
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<T_PUBLIC_PROFILE_ROW | null>(null);
  const [avatarUri, setAvatarUri] = useState<string | null>(null);
  const [posts, setPosts] = useState<T_FEED_ITEM[]>([]);
  const [postsCount, setPostsCount] = useState(0);
  const [followersCount, setFollowersCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [isFollowing, setIsFollowing] = useState(false);
  const [followUpdating, setFollowUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const viewerId = viewer?.id;

  const load = useCallback(async () => {
    if (!userId) {
      setProfile(null);
      setAvatarUri(null);
      setPosts([]);
      setPostsCount(0);
      setFollowersCount(0);
      setFollowingCount(0);
      setIsFollowing(false);
      setError(null);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError(null);

      const { data: profileData, error: profileError } = await supabase
        .from("profiles")
        .select("id, name, username, bio, avatar_url")
        .eq("id", userId)
        .maybeSingle();

      if (profileError) throw profileError;

      if (!profileData) {
        setProfile(null);
        setAvatarUri(null);
        setPosts([]);
        setPostsCount(0);
        setFollowersCount(0);
        setFollowingCount(0);
        setIsFollowing(false);
        setError("Profile not found");
        return;
      }

      setProfile(profileData as T_PUBLIC_PROFILE_ROW);
      setAvatarUri(resolveAvatarUri(profileData.avatar_url));

      const { count: postCount, error: countErr } = await supabase
        .from("posts")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId);
      if (countErr) throw countErr;
      setPostsCount(postCount ?? 0);

      const counts = await loadFollowCountsForUser(userId);
      setFollowersCount(counts.followers);
      setFollowingCount(counts.following);

      if (viewerId && viewerId !== userId) {
        setIsFollowing(await checkIsFollowing(viewerId, userId));
      } else {
        setIsFollowing(false);
      }

      const { data: postsData, error: postsError } = await supabase
        .from("posts")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });
      if (postsError) throw postsError;

      const enriched = await enrichFeedWithSharedPosts((postsData ?? []) as any[], viewerId);
      setPosts(isHidden(userId) ? [] : filterFeedItems(enriched, isHidden));
    } catch (e: unknown) {
      const msg =
        e && typeof e === "object" && "message" in e
          ? String((e as { message?: string }).message)
          : "Failed to load profile";
      setProfile(null);
      setAvatarUri(null);
      setPosts([]);
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [isHidden, userId, viewerId]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleFollow = useCallback(async () => {
    if (!viewerId || !userId || viewerId === userId || followUpdating) return;

    const next = !isFollowing;
    setFollowUpdating(true);
    setIsFollowing(next);
    setFollowersCount((c) => Math.max(0, c + (next ? 1 : -1)));

    try {
      if (next) {
        const { error: insErr } = await supabase.from("follows").insert({
          follower_id: viewerId,
          following_id: userId,
        });
        if (insErr) {
          const { error: fbErr } = await supabase.from("user_follows").insert({
            follower_id: viewerId,
            following_id: userId,
          });
          if (fbErr) throw fbErr;
        }
      } else {
        const { error: delErr } = await supabase
          .from("follows")
          .delete()
          .eq("follower_id", viewerId)
          .eq("following_id", userId);
        if (delErr) {
          const { error: fbDel } = await supabase
            .from("user_follows")
            .delete()
            .eq("follower_id", viewerId)
            .eq("following_id", userId);
          if (fbDel) throw fbDel;
        }
      }
    } catch {
      setIsFollowing(!next);
      setFollowersCount((c) => Math.max(0, c + (next ? -1 : 1)));
    } finally {
      setFollowUpdating(false);
    }
  }, [viewerId, userId, isFollowing, followUpdating]);

  return {
    loading,
    profile,
    avatarUri,
    posts,
    postsCount,
    followersCount,
    followingCount,
    isFollowing,
    followUpdating,
    toggleFollow,
    error,
    refresh: load,
    viewerId,
    isUserHidden: isHidden(userId),
    isBlockedByMe: isBlockedByMe(userId),
  };
}
