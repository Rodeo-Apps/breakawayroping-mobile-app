import { supabase } from "@/lib/supabase";
import type { T_FEED_ITEM, T_FEED_SHARED_EMBED } from "./types";

async function loadProfilesMap(
  userIds: string[],
): Promise<Record<string, { id: string; name?: string; avatar_url?: string }>> {
  if (userIds.length === 0) return {};
  const { data } = await supabase
    .from("profiles")
    .select("id, name, avatar_url")
    .in("id", [...new Set(userIds)]);
  return (data ?? []).reduce(
    (acc, row: { id: string; name?: string; avatar_url?: string }) => {
      acc[row.id] = { id: row.id, name: row.name, avatar_url: row.avatar_url };
      return acc;
    },
    {} as Record<string, { id: string; name?: string; avatar_url?: string }>,
  );
}

async function loadLikeCommentCounts(postIds: string[]) {
  if (postIds.length === 0) {
    return {
      likeCountByPostId: {} as Record<string, number>,
      commentCountByPostId: {} as Record<string, number>,
    };
  }
  const unique = [...new Set(postIds)];
  const [likesRes, commentsRes] = await Promise.all([
    supabase.from("post_likes").select("post_id").in("post_id", unique),
    supabase.from("post_comments").select("post_id").in("post_id", unique),
  ]);

  const likeCountByPostId = (likesRes.data ?? []).reduce(
    (acc: Record<string, number>, row: { post_id: string }) => {
      acc[row.post_id] = (acc[row.post_id] ?? 0) + 1;
      return acc;
    },
    {},
  );

  const commentCountByPostId = (commentsRes.data ?? []).reduce(
    (acc: Record<string, number>, row: { post_id: string }) => {
      acc[row.post_id] = (acc[row.post_id] ?? 0) + 1;
      return acc;
    },
    {},
  );

  return { likeCountByPostId, commentCountByPostId };
}

async function loadViewerSocialState(postIds: string[], viewerId?: string | null) {
  const liked = new Set<string>();
  const bookmarked = new Set<string>();
  if (!viewerId || postIds.length === 0) {
    return { liked, bookmarked };
  }
  const unique = [...new Set(postIds)];
  const [likesRes, bookmarksRes] = await Promise.all([
    supabase
      .from("post_likes")
      .select("post_id")
      .in("post_id", unique)
      .eq("user_id", viewerId),
    supabase
      .from("post_bookmarks")
      .select("post_id")
      .in("post_id", unique)
      .eq("user_id", viewerId),
  ]);
  (likesRes.data ?? []).forEach((row: { post_id: string }) => {
    liked.add(row.post_id);
  });
  (bookmarksRes.data ?? []).forEach((row: { post_id: string }) => {
    bookmarked.add(row.post_id);
  });
  return { liked, bookmarked };
}

/**
 * Attaches `shared_post` for repost rows and merges like/comment counts for feed + embedded originals.
 */
export async function enrichFeedWithSharedPosts(
  rawPosts: any[],
  viewerId?: string | null,
): Promise<T_FEED_ITEM[]> {
  if (!rawPosts.length) return [];

  const postIds = rawPosts.map((p) => p.id as string);
  const sharedPostIds = [
    ...new Set(
      rawPosts.map((p) => p.shared_post_id).filter(Boolean) as string[],
    ),
  ];

  let sharedRows: any[] = [];
  if (sharedPostIds.length > 0) {
    const { data, error } = await supabase.from("posts").select("*").in("id", sharedPostIds);
    if (!error && data) sharedRows = data;
  }
  const sharedById: Record<string, any> = {};
  sharedRows.forEach((r) => {
    sharedById[r.id] = r;
  });

  const userIdSet = new Set<string>();
  rawPosts.forEach((p) => userIdSet.add(p.user_id));
  sharedRows.forEach((p) => userIdSet.add(p.user_id));

  const profilesMap = await loadProfilesMap([...userIdSet]);

  const allIdsForCounts = [...new Set([...postIds, ...sharedPostIds])];
  const [{ likeCountByPostId, commentCountByPostId }, viewerSocial] =
    await Promise.all([
      loadLikeCommentCounts(allIdsForCounts),
      loadViewerSocialState(allIdsForCounts, viewerId),
    ]);

  return rawPosts.map((post) => {
    const fallbackLikeCount = post.like_count ?? post.likes_count ?? 0;
    const fallbackCommentCount = post.comment_count ?? post.comments_count ?? 0;
    const fallbackRepostCount = post.repost_count ?? 0;

    let shared_post: T_FEED_SHARED_EMBED | null | undefined;
    if (post.shared_post_id && sharedById[post.shared_post_id]) {
      const sp = sharedById[post.shared_post_id];
      shared_post = {
        id: sp.id,
        user_id: sp.user_id,
        content: sp.content ?? "",
        media_urls: Array.isArray(sp.media_urls) ? sp.media_urls : [],
        post_type: sp.post_type ?? "text",
        run_id: sp.run_id ?? null,
        horse_id: sp.horse_id ?? null,
        location: sp.location ?? null,
        created_at: sp.created_at,
        like_count: likeCountByPostId[sp.id] ?? sp.like_count ?? 0,
        comment_count: commentCountByPostId[sp.id] ?? sp.comment_count ?? 0,
        repost_count: sp.repost_count ?? 0,
        profiles: profilesMap[sp.user_id] || {
          id: sp.user_id,
          name: "Unknown",
          avatar_url: "",
        },
      };
    }

    return {
      ...post,
      like_count: likeCountByPostId[post.id] ?? fallbackLikeCount,
      comment_count: commentCountByPostId[post.id] ?? fallbackCommentCount,
      repost_count: fallbackRepostCount,
      profiles: profilesMap[post.user_id] || {
        id: post.user_id,
        name: "Unknown",
        avatar_url: "",
      },
      shared_post: shared_post ?? null,
      liked_by_me: viewerSocial.liked.has(post.id),
      bookmarked_by_me: viewerSocial.bookmarked.has(post.id),
    } as T_FEED_ITEM;
  });
}
