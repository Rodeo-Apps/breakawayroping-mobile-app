import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { maskProfanity } from "@/utils/profanityFilter";
import type { T_POST_COMMENT_NODE, T_POST_COMMENT_PROFILE } from "./postCommentsTypes";

const isMissingTableError = (error: unknown) =>
  (error as { code?: string })?.code === "PGRST205";

function buildCommentTree(
  rows: Array<{
    id: string;
    post_id: string;
    user_id: string;
    content: string;
    parent_comment_id: string | null;
    like_count: number | null;
    dislike_count: number | null;
    created_at: string;
    profile: T_POST_COMMENT_PROFILE;
  }>,
): T_POST_COMMENT_NODE[] {
  const map = new Map<string, T_POST_COMMENT_NODE>();
  rows.forEach((r) => {
    map.set(r.id, {
      id: r.id,
      post_id: r.post_id,
      user_id: r.user_id,
      content: r.content,
      parent_comment_id: r.parent_comment_id,
      like_count: r.like_count ?? 0,
      dislike_count: r.dislike_count ?? 0,
      created_at: r.created_at,
      profile: r.profile,
      replies: [],
    });
  });

  const roots: T_POST_COMMENT_NODE[] = [];
  rows.forEach((r) => {
    const node = map.get(r.id)!;
    if (r.parent_comment_id) {
      const parent = map.get(r.parent_comment_id);
      if (parent) parent.replies.push(node);
      else roots.push(node);
    } else {
      roots.push(node);
    }
  });
  return roots;
}

function sortCommentTree(nodes: T_POST_COMMENT_NODE[]) {
  nodes.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  nodes.forEach((n) => sortCommentTree(n.replies));
}

export const usePostComments = (postId: string | undefined, userId: string | undefined) => {
  const [comments, setComments] = useState<T_POST_COMMENT_NODE[]>([]);
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [dislikedIds, setDislikedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!postId) {
      setComments([]);
      setLoading(false);
      return;
    }

    try {
      setError(null);
      setLoading(true);

      const { data: rows, error: qError } = await supabase
        .from("post_comments")
        .select(
          "id, post_id, user_id, content, parent_comment_id, like_count, dislike_count, created_at",
        )
        .eq("post_id", postId)
        .order("created_at", { ascending: true });

      if (qError) {
        if (isMissingTableError(qError)) {
          setComments([]);
          return;
        }
        throw qError;
      }

      const list = rows || [];
      if (list.length === 0) {
        setComments([]);
        setLikedIds(new Set());
        setDislikedIds(new Set());
        return;
      }

      const userIds = [...new Set(list.map((c) => c.user_id))];
      const profilesMap: Record<string, T_POST_COMMENT_PROFILE> = {};
      if (userIds.length > 0) {
        const { data: profiles } = await supabase
          .from("profiles")
          .select("id, name, avatar_url")
          .in("id", userIds);
        (profiles || []).forEach((p: T_POST_COMMENT_PROFILE) => {
          profilesMap[p.id] = p;
        });
      }

      const withProfiles = list.map((c: (typeof list)[0]) => ({
        ...c,
        profile: profilesMap[c.user_id] ?? {
          id: c.user_id,
          name: "Unknown",
          avatar_url: null,
        },
      }));

      const tree = buildCommentTree(withProfiles);
      sortCommentTree(tree);
      setComments(tree);

      const commentIds = list.map((c) => c.id);
      if (userId && commentIds.length > 0) {
        const [likesRes, dislikesRes] = await Promise.all([
          supabase.from("comment_likes").select("comment_id").eq("user_id", userId).in("comment_id", commentIds),
          supabase.from("comment_dislikes").select("comment_id").eq("user_id", userId).in("comment_id", commentIds),
        ]);

        if (!likesRes.error) {
          setLikedIds(new Set((likesRes.data || []).map((r: { comment_id: string }) => r.comment_id)));
        } else if (!isMissingTableError(likesRes.error)) {
          setLikedIds(new Set());
        }

        if (!dislikesRes.error) {
          setDislikedIds(
            new Set((dislikesRes.data || []).map((r: { comment_id: string }) => r.comment_id)),
          );
        } else if (isMissingTableError(dislikesRes.error)) {
          setDislikedIds(new Set());
        } else {
          setDislikedIds(new Set());
        }
      } else {
        setLikedIds(new Set());
        setDislikedIds(new Set());
      }
    } catch (e: unknown) {
      setComments([]);
      setError(typeof (e as Error)?.message === "string" ? (e as Error).message : "Failed to load comments");
    } finally {
      setLoading(false);
    }
  }, [postId, userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const submitComment = useCallback(
    async (text: string, parentCommentId: string | null) => {
      if (!postId || !userId || !text.trim()) return;
      setSubmitting(true);
      try {
        const { error: insErr } = await supabase.from("post_comments").insert({
          post_id: postId,
          user_id: userId,
          content: maskProfanity(text.trim()),
          parent_comment_id: parentCommentId,
        });
        if (insErr) throw insErr;

        await load();
      } catch (e: unknown) {
        throw e;
      } finally {
        setSubmitting(false);
      }
    },
    [postId, userId, load],
  );

  const toggleLike = useCallback(
    async (commentId: string, likeCount: number, dislikeCount: number) => {
      if (!userId) return;
      const liked = likedIds.has(commentId);
      const disliked = dislikedIds.has(commentId);

      if (liked) {
        const { error: delErr } = await supabase
          .from("comment_likes")
          .delete()
          .eq("comment_id", commentId)
          .eq("user_id", userId);
        if (!delErr) {
          await supabase
            .from("post_comments")
            .update({ like_count: Math.max(0, likeCount - 1) })
            .eq("id", commentId);
        }
      } else {
        if (disliked) {
          await supabase
            .from("comment_dislikes")
            .delete()
            .eq("comment_id", commentId)
            .eq("user_id", userId);
          await supabase
            .from("post_comments")
            .update({ dislike_count: Math.max(0, dislikeCount - 1) })
            .eq("id", commentId);
        }
        const { error: insErr } = await supabase.from("comment_likes").insert({
          comment_id: commentId,
          user_id: userId,
        });
        if (!insErr) {
          await supabase
            .from("post_comments")
            .update({ like_count: likeCount + 1 })
            .eq("id", commentId);
        }
      }
      await load();
    },
    [userId, likedIds, dislikedIds, load],
  );

  const toggleDislike = useCallback(
    async (commentId: string, likeCount: number, dislikeCount: number) => {
      if (!userId) return;
      const liked = likedIds.has(commentId);
      const disliked = dislikedIds.has(commentId);

      if (disliked) {
        const { error: delErr } = await supabase
          .from("comment_dislikes")
          .delete()
          .eq("comment_id", commentId)
          .eq("user_id", userId);
        if (!delErr) {
          await supabase
            .from("post_comments")
            .update({ dislike_count: Math.max(0, dislikeCount - 1) })
            .eq("id", commentId);
        }
      } else {
        if (liked) {
          await supabase
            .from("comment_likes")
            .delete()
            .eq("comment_id", commentId)
            .eq("user_id", userId);
          await supabase
            .from("post_comments")
            .update({ like_count: Math.max(0, likeCount - 1) })
            .eq("id", commentId);
        }
        const { error: insErr } = await supabase.from("comment_dislikes").insert({
          comment_id: commentId,
          user_id: userId,
        });
        if (!insErr) {
          await supabase
            .from("post_comments")
            .update({ dislike_count: dislikeCount + 1 })
            .eq("id", commentId);
        }
      }
      await load();
    },
    [userId, likedIds, dislikedIds, load],
  );

  const refresh = useCallback(() => load(), [load]);

  return {
    comments,
    likedIds,
    dislikedIds,
    loading,
    submitting,
    error,
    submitComment,
    toggleLike,
    toggleDislike,
    refresh,
  };
};
