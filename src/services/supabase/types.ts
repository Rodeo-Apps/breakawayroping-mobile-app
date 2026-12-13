export type T_STORY = {
    id: string;
    user_id: string;
    media_url: string;
    media_type: string;
    created_at: string;
    expires_at?: string;
};

export type T_STORY_ITEM = {
    user_id: string;
    name: string;
    avatar_url: string;
    stories: T_STORY[];
    has_unviewed: boolean;
    /** Home strip: current user cell with add affordance */
    is_self?: boolean;
};

/** Original post embedded under a repost (Twitter-style quoted content) */
export type T_FEED_SHARED_EMBED = {
    id: string;
    user_id: string;
    content: string;
    media_urls: string[];
    post_type: string;
    run_id: string | null;
    horse_id: string | null;
    location: string | null;
    created_at: string;
    like_count: number;
    comment_count: number;
    repost_count: number;
    profiles: {
        id: string;
        name?: string;
        avatar_url?: string;
    };
};

export type T_FEED_ITEM = {
    id: string;
    user_id: string;
    content: string;
    media_urls: string[];
    post_type: string;
    run_id: string | null;
    horse_id: string | null;
    location: string | null;
    privacy: string;
    is_shared: boolean;
    shared_post_id: string | null;
    created_at: string;
    like_count: number;
    comment_count: number;
    repost_count: number;
    profiles: {
        id: string;
        name?: string;
        avatar_url?: string;
    };
    /** Present when is_shared and shared_post_id resolve to another post */
    shared_post?: T_FEED_SHARED_EMBED | null;
    /** Viewer like/bookmark state, batched during feed enrich */
    liked_by_me?: boolean;
    bookmarked_by_me?: boolean;
};