import { createContext, useContext, useEffect, useMemo, useRef } from "react";
import { useSyncExternalStore } from "react";
import type { ViewToken } from "react-native";
import { Image } from "expo-image";
import type { T_FEED_ITEM } from "@/services/supabase/types";

export type FeedVideoState = {
  isMounted: boolean;
  isPlaying: boolean;
};

export const FEED_LIST_PERF = {
  initialNumToRender: 4,
  maxToRenderPerBatch: 3,
  windowSize: 7,
  updateCellsBatchingPeriod: 50,
  onEndReachedThreshold: 0.2,
  removeClippedSubviews: false,
} as const;

const MOUNT_VIEWABILITY = {
  itemVisiblePercentThreshold: 10,
  minimumViewTime: 40,
};

const PLAY_VIEWABILITY = {
  itemVisiblePercentThreshold: 55,
  minimumViewTime: 80,
};

const EMPTY_VIDEO_STATE: FeedVideoState = {
  isMounted: false,
  isPlaying: false,
};

function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) {
    if (!b.has(id)) return false;
  }
  return true;
}

function feedRowId(token: ViewToken): string | null {
  const row = token.item as T_FEED_ITEM | undefined;
  return row?.id ?? null;
}

function isVideoFeedRow(item: T_FEED_ITEM | undefined): boolean {
  if (!item) return false;
  if (item.post_type === "video" && item.media_urls?.[0]) return true;
  if (
    item.shared_post?.post_type === "video" &&
    item.shared_post.media_urls?.[0]
  ) {
    return true;
  }
  return false;
}

export function collectFeedPhotoUris(tokens: ViewToken[]): string[] {
  const uris: string[] = [];
  for (const token of tokens) {
    const item = token.item as T_FEED_ITEM | undefined;
    if (!item) continue;
    const url = item.media_urls?.[0];
    if (url && item.post_type !== "video") uris.push(url);
    const shared = item.shared_post;
    if (shared?.media_urls?.[0] && shared.post_type !== "video") {
      uris.push(shared.media_urls[0]);
    }
  }
  return uris;
}

export function usePrefetchFeedImages(items: T_FEED_ITEM[]) {
  const seenRef = useRef(new Set<string>());

  useEffect(() => {
    const uris: string[] = [];
    for (const item of items) {
      const url = item.media_urls?.[0];
      if (url && item.post_type !== "video") uris.push(url);
      const shared = item.shared_post;
      if (shared?.media_urls?.[0] && shared.post_type !== "video") {
        uris.push(shared.media_urls[0]);
      }
    }
    const next = uris.filter((uri) => !seenRef.current.has(uri));
    if (!next.length) return;
    next.forEach((uri) => seenRef.current.add(uri));
    void Image.prefetch(next).catch(() => undefined);
  }, [items]);
}

export type FeedViewabilityStore = {
  getPostSnapshot: (postId: string) => FeedVideoState;
  subscribe: (postId: string, onStoreChange: () => void) => () => void;
  setMountedIds: (ids: Set<string>) => void;
  setPlayingId: (id: string | null) => void;
  reset: () => void;
};

export function createFeedViewabilityStore(): FeedViewabilityStore {
  let mountedIds = new Set<string>();
  let playingId: string | null = null;
  const listenersById = new Map<string, Set<() => void>>();
  const snapCache = new Map<string, FeedVideoState>();

  const getPostSnapshot = (postId: string): FeedVideoState => {
    const next: FeedVideoState = {
      isMounted: mountedIds.has(postId),
      isPlaying: playingId === postId,
    };
    const prev = snapCache.get(postId);
    if (
      prev &&
      prev.isMounted === next.isMounted &&
      prev.isPlaying === next.isPlaying
    ) {
      return prev;
    }
    snapCache.set(postId, next);
    return next;
  };

  const notify = (ids: Iterable<string>) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (!id || seen.has(id)) continue;
      seen.add(id);
      listenersById.get(id)?.forEach((listener) => listener());
    }
  };

  return {
    getPostSnapshot,
    subscribe: (postId, onStoreChange) => {
      let bucket = listenersById.get(postId);
      if (!bucket) {
        bucket = new Set();
        listenersById.set(postId, bucket);
      }
      bucket.add(onStoreChange);
      return () => {
        bucket?.delete(onStoreChange);
      };
    },
    setMountedIds: (ids) => {
      if (setsEqual(mountedIds, ids)) return;
      const changed = new Set<string>([...mountedIds, ...ids]);
      mountedIds = ids;
      if (playingId && !ids.has(playingId)) {
        changed.add(playingId);
        playingId = null;
      }
      notify(changed);
    },
    setPlayingId: (id) => {
      if (playingId === id) return;
      const changed = [playingId, id].filter(Boolean) as string[];
      playingId = id;
      notify(changed);
    },
    reset: () => {
      const changed = new Set<string>([...mountedIds]);
      if (playingId) changed.add(playingId);
      mountedIds = new Set();
      playingId = null;
      snapCache.clear();
      notify(changed);
    },
  };
}

const FeedViewabilityContext = createContext<FeedViewabilityStore | null>(null);

export const FeedViewabilityProvider = FeedViewabilityContext.Provider;

export function useFeedVideoState(postId: string): FeedVideoState {
  const store = useContext(FeedViewabilityContext);
  return useSyncExternalStore(
    (onStoreChange) => {
      if (!store) return () => undefined;
      return store.subscribe(postId, onStoreChange);
    },
    () => store?.getPostSnapshot(postId) ?? EMPTY_VIDEO_STATE,
    () => EMPTY_VIDEO_STATE,
  );
}

export function useFeedViewabilityController() {
  const storeRef = useRef<FeedViewabilityStore | null>(null);
  if (!storeRef.current) {
    storeRef.current = createFeedViewabilityStore();
  }
  const store = storeRef.current;

  useEffect(() => {
    return () => store.reset();
  }, [store]);

  const viewabilityConfigCallbackPairs = useMemo(
    () => [
      {
        viewabilityConfig: MOUNT_VIEWABILITY,
        onViewableItemsChanged: ({
          viewableItems,
        }: {
          viewableItems: ViewToken[];
        }) => {
          const next = new Set<string>();
          for (const token of viewableItems) {
            const id = feedRowId(token);
            if (id) next.add(id);
          }
          store.setMountedIds(next);
          const uris = collectFeedPhotoUris(viewableItems);
          if (uris.length) {
            void Image.prefetch(uris).catch(() => undefined);
          }
        },
      },
      {
        viewabilityConfig: PLAY_VIEWABILITY,
        onViewableItemsChanged: ({
          viewableItems,
        }: {
          viewableItems: ViewToken[];
        }) => {
          let bestId: string | null = null;
          for (const token of viewableItems) {
            if (!token.isViewable) continue;
            const item = token.item as T_FEED_ITEM | undefined;
            const id = item?.id;
            if (!id || !isVideoFeedRow(item)) continue;
            bestId = id;
            break;
          }
          store.setPlayingId(bestId);
        },
      },
    ],
    [store],
  );

  return { store, viewabilityConfigCallbackPairs };
}
