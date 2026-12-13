import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";
import { T_FEED_ITEM, T_STORY, T_STORY_ITEM } from "./types";
import { enrichFeedWithSharedPosts } from "./enrichFeedWithSharedPosts";
import { onBlocksChanged, onHomeFeedRefresh } from "@/utils/feedEvents";
import { filterFeedItems, filterStoryItems } from "@/utils/blockFilter";
import { useBlockedUsersContext } from "@/provider/BlockedUsersProvider";
import { rankFeedPosts } from "@/utils/feedRanking";

// Size of the candidate pool we pull before ranking. Larger than the page
// size so the personalization/randomization has meaningful room to reorder.
const FEED_CANDIDATE_POOL = 200;
const FEED_PAGE_SIZE = 20;
const LOAD_MORE_SIZE = 20;

export const useHomeData = () => {
  const { profile, user } = useAuth();
  const { isHidden } = useBlockedUsersContext();
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [stories, setStories] = useState<T_STORY_ITEM[]>([]);
  const [feeds, setFeeds] = useState<T_FEED_ITEM[]>([]);
  const [hasMoreFeeds, setHasMoreFeeds] = useState(true);
  const followingIdsRef = useRef<string[] | null>(null);
  const loadingMoreRef = useRef(false);
  const hasMoreFeedsRef = useRef(true);
  const feedsRef = useRef<T_FEED_ITEM[]>([]);

  const loadFollowingIds = useCallback(
    async (force = false): Promise<string[]> => {
      if (!force && followingIdsRef.current) return followingIdsRef.current;
      if (!profile?.id) {
        followingIdsRef.current = [];
        return [];
      }
      const { data: followsData } = await supabase
        .from("follows")
        .select("following_id")
        .eq("follower_id", profile.id);
      followingIdsRef.current = (followsData ?? []).map(
        (row: { following_id: string }) => row.following_id,
      );
      return followingIdsRef.current;
    },
    [profile?.id],
  );

  const loadStories = useCallback(async (): Promise<T_STORY_ITEM[]> => {
    if (!profile?.id) return [];

    const { data: storiesData, error: storiesError } = await supabase
      .from("stories")
      .select("*")
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false });

    if (storiesError) throw storiesError;

    const rawStories = (storiesData ?? []) as T_STORY[];
    const userIds = [...new Set(rawStories.map((story) => story.user_id))];

    let profilesMap: Record<string, { name?: string; avatar_url?: string }> =
      {};
    if (userIds.length > 0) {
      const { data: profilesData } = await supabase
        .from("profiles")
        .select("id, name, avatar_url")
        .in("id", userIds);

      profilesMap = (profilesData ?? []).reduce(
        (acc, row: any) => {
          acc[row.id] = {
            name: row.name,
            avatar_url: row.avatar_url,
          };
          return acc;
        },
        {} as Record<string, { name?: string; avatar_url?: string }>,
      );
    }

    const currentUserDisplayName =
      profile.name ||
      (user?.user_metadata?.full_name as string) ||
      (user?.user_metadata?.name as string) ||
      "Unknown";
    const currentUserAvatar = profile.avatar_url || "";

    const groupedStories = new Map<string, T_STORY_ITEM>();
    rawStories.forEach((story) => {
      const isCurrentUser = story.user_id === profile.id;
      const profileData = isCurrentUser
        ? { name: currentUserDisplayName, avatar_url: currentUserAvatar }
        : profilesMap[story.user_id];

      if (!groupedStories.has(story.user_id)) {
        groupedStories.set(story.user_id, {
          user_id: story.user_id,
          name: profileData?.name || "Unknown",
          avatar_url: profileData?.avatar_url || "",
          stories: [],
          has_unviewed: false,
        });
      }

      groupedStories.get(story.user_id)!.stories.push(story);
    });

    const { data: viewedData } = await supabase
      .from("story_views")
      .select("story_id")
      .eq("viewer_id", profile.id);

    const viewedStoryIds = new Set(
      (viewedData ?? []).map((row: any) => row.story_id),
    );
    groupedStories.forEach((group) => {
      group.has_unviewed = group.stories.some(
        (story) => !viewedStoryIds.has(story.id),
      );
    });

    return filterStoryItems(Array.from(groupedStories.values()), isHidden);
  }, [profile?.id, profile?.name, profile?.avatar_url, user?.user_metadata, isHidden]);

  const loadFeeds = useCallback(async (): Promise<T_FEED_ITEM[]> => {
    // Pull a larger, recent candidate pool, then rank it for a personalized +
    // lightly randomized feed instead of a strict newest-first ordering.
    const { data: postsData, error: postsError } = await supabase
      .from("posts")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(FEED_CANDIDATE_POOL);

    if (postsError) throw postsError;

    const followingIds = await loadFollowingIds(true);

    const rawPosts = (postsData ?? []) as any[];
    const ranked = rankFeedPosts(rawPosts, followingIds, FEED_PAGE_SIZE, profile?.id);
    const enriched = await enrichFeedWithSharedPosts(ranked, profile?.id);
    return filterFeedItems(enriched, isHidden);
  }, [isHidden, loadFollowingIds, profile?.id]);

  const loadHomeData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [nextStories, nextFeeds] = await Promise.all([
        loadStories(),
        loadFeeds(),
      ]);
      setStories(nextStories);
      feedsRef.current = nextFeeds;
      setFeeds(nextFeeds);
      hasMoreFeedsRef.current = nextFeeds.length >= FEED_PAGE_SIZE;
      setHasMoreFeeds(hasMoreFeedsRef.current);
    } catch (error) {
      console.error("Error loading home data:", error);
      setStories([]);
      feedsRef.current = [];
      setFeeds([]);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [loadFeeds, loadStories]);

  const loadMoreFeeds = useCallback(async () => {
    if (loadingMoreRef.current || !hasMoreFeedsRef.current) return;

    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const shownIds = feedsRef.current.map((item) => item.id);
      let query = supabase
        .from("posts")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(LOAD_MORE_SIZE * 2);

      if (shownIds.length > 0) {
        query = query.not("id", "in", `(${shownIds.join(",")})`);
      }

      const { data: postsData, error: postsError } = await query;
      if (postsError) throw postsError;

      const followingIds = await loadFollowingIds(false);
      const rawPosts = (postsData ?? []) as any[];
      const unseen = rawPosts.filter((post) => !shownIds.includes(post.id));
      const ranked = rankFeedPosts(
        unseen,
        followingIds,
        LOAD_MORE_SIZE,
        profile?.id,
      );
      const enriched = await enrichFeedWithSharedPosts(ranked, profile?.id);
      const filtered = filterFeedItems(enriched, isHidden);

      setFeeds((prev) => {
        const existing = new Set(prev.map((item) => item.id));
        const unique = filtered.filter((item) => !existing.has(item.id));
        const next = unique.length ? [...prev, ...unique] : prev;
        feedsRef.current = next;
        return next;
      });
      hasMoreFeedsRef.current = unseen.length >= LOAD_MORE_SIZE;
      setHasMoreFeeds(hasMoreFeedsRef.current);
    } catch (error) {
      console.error("Error loading more feeds:", error);
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [isHidden, loadFollowingIds, profile?.id]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadHomeData(false);
    } finally {
      setRefreshing(false);
    }
  }, [loadHomeData]);

  useEffect(() => {
    void loadHomeData();
  }, [loadHomeData]);

  useEffect(() => {
    const refreshSub = onHomeFeedRefresh(() => {
      void loadHomeData(true);
    });
    const blocksSub = onBlocksChanged(() => {
      void loadHomeData(true);
    });

    return () => {
      refreshSub.remove();
      blocksSub.remove();
    };
  }, [loadHomeData]);

  return {
    loading,
    refreshing,
    loadingMore,
    hasMoreFeeds,
    stories,
    feeds,
    refreshHomeData: (silent = true) => loadHomeData(silent),
    loadMoreFeeds,
    refresh,
  };
};
