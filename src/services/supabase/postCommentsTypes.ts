export type T_POST_COMMENT_PROFILE = {
  id: string;
  name: string | null;
  avatar_url?: string | null;
};

export type T_POST_COMMENT_NODE = {
  id: string;
  post_id: string;
  user_id: string;
  content: string;
  parent_comment_id: string | null;
  like_count: number;
  dislike_count: number;
  created_at: string;
  profile: T_POST_COMMENT_PROFILE;
  replies: T_POST_COMMENT_NODE[];
};
