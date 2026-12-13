/**
 * Personalized + randomized home-feed ranking.
 *
 * The previous feed was strictly reverse-chronological (newest first), which
 * meant the same posts always sat at the top and older / less active accounts
 * were rarely seen. This ranks a larger candidate pool by a blended score:
 *
 *   score = recency + engagement + following-boost + random jitter
 *
 * The random jitter keeps the feed feeling fresh between refreshes while the
 * deterministic components keep relevant (recent, popular, followed) content
 * near the top.
 */

export type T_RANKABLE_POST = {
  id: string;
  user_id?: string | null;
  created_at?: string | null;
  like_count?: number | null;
  comment_count?: number | null;
  [key: string]: unknown;
};

const HOUR_MS = 60 * 60 * 1000;

const recencyScore = (createdAt?: string | null): number => {
  if (!createdAt) return 0;
  const ts = new Date(createdAt).getTime();
  if (Number.isNaN(ts)) return 0;
  const ageHours = Math.max(0, (Date.now() - ts) / HOUR_MS);
  // Smooth decay: ~1.0 for brand-new posts, ~0.5 at 48h, tailing off after.
  return 1 / (1 + ageHours / 48);
};

const engagementScore = (post: T_RANKABLE_POST): number => {
  const likes = Math.max(0, Number(post.like_count ?? 0));
  const comments = Math.max(0, Number(post.comment_count ?? 0));
  // Comments are weighted higher than likes; log-dampened so a few viral
  // posts don't permanently dominate the feed.
  return Math.log1p(likes + comments * 2);
};

/**
 * Ranks posts for the personalized home feed.
 *
 * @param posts          Candidate posts (a larger pool than the page size).
 * @param followingIds   IDs of accounts the viewer follows (boosted).
 * @param limit          Number of posts to return.
 * @param currentUserId  Current user's ID (own posts get prioritized).
 */
export function rankFeedPosts<T extends T_RANKABLE_POST>(
  posts: T[],
  followingIds: Iterable<string> = [],
  limit = 20,
  currentUserId?: string | null,
): T[] {
  const following = new Set(followingIds);
  const FIVE_MINUTES_MS = 5 * 60 * 1000;

  const scored = posts.map((post) => {
    const recency = recencyScore(post.created_at);
    const engagement = engagementScore(post);
    const followBoost = post.user_id && following.has(post.user_id) ? 1.25 : 0;
    
    // Check if this is a very recent post (< 5 minutes old)
    const postTime = post.created_at ? new Date(post.created_at).getTime() : 0;
    const ageMs = Date.now() - postTime;
    const isVeryRecent = ageMs > 0 && ageMs < FIVE_MINUTES_MS;
    
    // Own-post boost: user's own posts get a massive boost to always appear first
    const ownPostBoost = currentUserId && post.user_id === currentUserId ? 10 : 0;
    
    // Remove jitter for very recent posts to keep ordering stable
    const jitter = isVeryRecent ? 0 : Math.random() * 0.6;

    // Weighted blend.
    const score =
      recency * 1.5 + engagement * 0.5 + followBoost + ownPostBoost + jitter;

    return { post, score, isVeryRecent };
  });

  // Sort by score
  scored.sort((a, b) => b.score - a.score);
  
  // Extract the top N posts
  const topPosts = scored.slice(0, limit);
  
  // Force very recent posts to the front while preserving their relative order
  const veryRecentPosts = topPosts.filter(s => s.isVeryRecent);
  const olderPosts = topPosts.filter(s => !s.isVeryRecent);
  
  // Sort very recent posts by creation time (newest first) to ensure deterministic order
  veryRecentPosts.sort((a, b) => {
    const timeA = a.post.created_at ? new Date(a.post.created_at).getTime() : 0;
    const timeB = b.post.created_at ? new Date(b.post.created_at).getTime() : 0;
    return timeB - timeA;
  });
  
  return [...veryRecentPosts.map(s => s.post), ...olderPosts.map(s => s.post)];
}
