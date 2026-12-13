import type { T_FEED_ITEM, T_STORY_ITEM } from "@/services/supabase/types";
import type { T_POST_COMMENT_NODE } from "@/services/supabase/postCommentsTypes";
import type { T_CONVERSATION } from "@/services/supabase/useMessages";

export type IsUserHiddenFn = (userId: string | null | undefined) => boolean;

/** User ids that contribute visible content on a feed row (author + embedded repost author). */
export const getFeedItemAuthorIds = (item: T_FEED_ITEM): string[] => {
  const ids: string[] = [];
  if (item.user_id) ids.push(String(item.user_id));
  if (item.shared_post?.user_id) ids.push(String(item.shared_post.user_id));
  return ids;
};

export const isFeedItemHidden = (
  item: T_FEED_ITEM,
  isHidden: IsUserHiddenFn,
): boolean => getFeedItemAuthorIds(item).some((id) => isHidden(id));

export const filterFeedItems = (
  items: T_FEED_ITEM[],
  isHidden: IsUserHiddenFn,
): T_FEED_ITEM[] => items.filter((item) => !isFeedItemHidden(item, isHidden));

export const filterStoryItems = (
  items: T_STORY_ITEM[],
  isHidden: IsUserHiddenFn,
): T_STORY_ITEM[] =>
  items.filter((story) => !isHidden(story.user_id));

export const filterConversations = (
  items: T_CONVERSATION[],
  isHidden: IsUserHiddenFn,
): T_CONVERSATION[] =>
  items.filter((conversation) => {
    if (conversation.type === "group") return true;
    const peerId = conversation.other_user_id ?? conversation.id;
    return !isHidden(peerId);
  });

export const filterCommentTree = (
  nodes: T_POST_COMMENT_NODE[],
  isHidden: IsUserHiddenFn,
): T_POST_COMMENT_NODE[] =>
  nodes
    .filter((node) => !isHidden(node.user_id))
    .map((node) => ({
      ...node,
      replies: filterCommentTree(node.replies, isHidden),
    }));

export const filterByUserId = <T>(
  items: T[],
  getUserId: (item: T) => string | null | undefined,
  isHidden: IsUserHiddenFn,
): T[] => items.filter((item) => !isHidden(getUserId(item)));
