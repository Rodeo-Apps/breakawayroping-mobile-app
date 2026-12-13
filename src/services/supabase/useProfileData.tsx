import { useCallback, useEffect, useState } from "react";
import { useFocusEffect } from "expo-router";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";
import { useBlockedUsersContext } from "@/provider/BlockedUsersProvider";
import { filterFeedItems } from "@/utils/blockFilter";
import { enrichFeedWithSharedPosts } from "./enrichFeedWithSharedPosts";
import { T_FEED_ITEM } from "./types";

export const useProfileData = () => {
  const { profile, user } = useAuth();
  const { isHidden } = useBlockedUsersContext();
  const [loading, setLoading] = useState(false);
  const [myPosts, setMyPosts] = useState<T_FEED_ITEM[]>([]);
  const [bookmarkedPosts, setBookmarkedPosts] = useState<T_FEED_ITEM[]>([]);
  const [profileName, setProfileName] = useState("Rider");
  const [profileBio, setProfileBio] = useState("");
  const [avatarUri, setAvatarUri] = useState<string | null>(null);
  const [postsCount, setPostsCount] = useState(0);
  const [followersCount, setFollowersCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const resolveAvatarUri = useCallback((rawAvatar?: string | null) => {
    if (!rawAvatar) return null;
    if (rawAvatar.startsWith("http://") || rawAvatar.startsWith("https://")) {
      return rawAvatar;
    }
    const { data } = supabase.storage.from("avatars").getPublicUrl(rawAvatar);
    return data?.publicUrl || null;
  }, []);

  const mapPosts = useCallback(async (rawPosts: any[]): Promise<T_FEED_ITEM[]> => {
    if (rawPosts.length === 0) return [];
    return enrichFeedWithSharedPosts(rawPosts, profile?.id);
  }, [profile?.id]);

  const loadProfileSection = useCallback(async () => {
    if (!profile?.id) return;

    const { data: profileData, error: profileError } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", profile.id)
      .maybeSingle();
    if (profileError) throw profileError;

    setProfileName(
      profileData?.name ||
        profile?.name ||
        (user?.user_metadata?.full_name as string) ||
        "Rider",
    );
    setProfileBio((profileData?.bio as string) || "");
    setAvatarUri(resolveAvatarUri(profileData?.avatar_url || profile?.avatar_url));

    const { count: myPostsCount, error: postsCountError } = await supabase
      .from("posts")
      .select("id", { count: "exact", head: true })
      .eq("user_id", profile.id);
    if (postsCountError) throw postsCountError;
    setPostsCount(myPostsCount || 0);

    const followersRes = await supabase
      .from("follows")
      .select("id", { count: "exact", head: true })
      .eq("following_id", profile.id);
    const followingRes = await supabase
      .from("follows")
      .select("id", { count: "exact", head: true })
      .eq("follower_id", profile.id);

    if (!followersRes.error && !followingRes.error) {
      setFollowersCount(followersRes.count || 0);
      setFollowingCount(followingRes.count || 0);
      return;
    }

    const fallbackFollowersRes = await supabase
      .from("user_follows")
      .select("id", { count: "exact", head: true })
      .eq("following_id", profile.id);
    const fallbackFollowingRes = await supabase
      .from("user_follows")
      .select("id", { count: "exact", head: true })
      .eq("follower_id", profile.id);

    setFollowersCount(fallbackFollowersRes.count || 0);
    setFollowingCount(fallbackFollowingRes.count || 0);
  }, [
    profile?.avatar_url,
    profile?.id,
    profile?.name,
    resolveAvatarUri,
    user?.user_metadata,
  ]);

  const loadProfileData = useCallback(async () => {
    if (!profile?.id) {
      setMyPosts([]);
      setBookmarkedPosts([]);
      setProfileName("Rider");
      setProfileBio("");
      setAvatarUri(null);
      setPostsCount(0);
      setFollowersCount(0);
      setFollowingCount(0);
      setError(null);
      return;
    }

    try {
      setLoading(true);
      setError(null);

      await loadProfileSection();

      const { data: myPostsData, error: myPostsError } = await supabase
        .from("posts")
        .select("*")
        .eq("user_id", profile.id)
        .order("created_at", { ascending: false });
      if (myPostsError) throw myPostsError;

      const { data: bookmarksData, error: bookmarksError } = await supabase
        .from("post_bookmarks")
        .select("post_id, created_at")
        .eq("user_id", profile.id)
        .order("created_at", { ascending: false });
      if (bookmarksError) throw bookmarksError;

      const bookmarkRows = (bookmarksData ?? []) as {
        post_id: string;
        created_at?: string;
      }[];
      const bookmarkPostIds = bookmarkRows.map((row) => row.post_id);

      let mappedBookmarkedPosts: T_FEED_ITEM[] = [];
      if (bookmarkPostIds.length > 0) {
        const { data: postsData, error: postsError } = await supabase
          .from("posts")
          .select("*")
          .in("id", bookmarkPostIds);
        if (postsError) throw postsError;

        mappedBookmarkedPosts = filterFeedItems(
          await mapPosts((postsData ?? []) as any[]),
          isHidden,
        );
        const sortOrder = new Map(bookmarkPostIds.map((id, index) => [id, index]));
        mappedBookmarkedPosts.sort(
          (a, b) => (sortOrder.get(a.id) ?? 0) - (sortOrder.get(b.id) ?? 0),
        );
      }

      const mappedMyPosts = await mapPosts((myPostsData ?? []) as any[]);
      setMyPosts(mappedMyPosts);
      setBookmarkedPosts(mappedBookmarkedPosts);
    } catch (e: any) {
      setMyPosts([]);
      setBookmarkedPosts([]);
      setProfileName("Rider");
      setProfileBio("");
      setAvatarUri(null);
      setPostsCount(0);
      setFollowersCount(0);
      setFollowingCount(0);
      setError(
        typeof e?.message === "string"
          ? e.message
          : "Failed to load profile data",
      );
    } finally {
      setLoading(false);
    }
  }, [isHidden, loadProfileSection, mapPosts, profile?.id]);

  useEffect(() => {
    void loadProfileData();
  }, [loadProfileData]);

  useFocusEffect(
    useCallback(() => {
      void loadProfileData();
    }, [loadProfileData]),
  );

  return {
    loading,
    myPosts,
    bookmarkedPosts,
    profileName,
    profileBio,
    avatarUri,
    postsCount,
    followersCount,
    followingCount,
    error,
    refreshProfileData: loadProfileData,
  };
};

