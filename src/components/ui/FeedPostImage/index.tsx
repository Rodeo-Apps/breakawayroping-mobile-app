import { Pressable, StyleSheet, View } from "react-native";
import React, { useEffect, useState } from "react";
import { Image } from "expo-image";
import type { FeedPostImageProps } from "./types";
import MediaLoadingOverlay from "@/components/ui/MediaLoadingOverlay";

const MIN_ASPECT = 0.8;
const MAX_ASPECT = 1.91;
const aspectRatioCache = new Map<string, number>();

function clampRatio(width: number, height: number): number {
  if (width <= 0 || height <= 0) return 1;
  const ratio = width / height;
  return Math.max(MIN_ASPECT, Math.min(MAX_ASPECT, ratio));
}

/** Renders feed photos at their natural aspect ratio, clamped to reasonable bounds, filling width with cover mode. */
export default function FeedPostImage({
  uri,
  onPress,
  className,
  accessibilityLabel = "View full photo",
}: FeedPostImageProps) {
  const [aspectRatio, setAspectRatio] = useState(
    () => aspectRatioCache.get(uri) ?? 1,
  );
  const [isLoading, setIsLoading] = useState(() => !aspectRatioCache.has(uri));

  useEffect(() => {
    const cached = aspectRatioCache.get(uri);
    setAspectRatio(cached ?? 1);
    setIsLoading(!cached);
  }, [uri]);

  useEffect(() => {
    if (!isLoading) return;
    const timeout = setTimeout(() => setIsLoading(false), 12000);
    return () => clearTimeout(timeout);
  }, [isLoading, uri]);

  const content = (
    <View
      className={`relative w-full overflow-hidden bg-background-secondary ${className ?? ""}`}
      style={{ aspectRatio }}
    >
      <Image
        source={{ uri }}
        style={styles.image}
        contentFit="cover"
        cachePolicy="memory-disk"
        recyclingKey={uri}
        priority="high"
        onLoad={(event) => {
          setIsLoading(false);
          const width = event.source?.width;
          const height = event.source?.height;
          if (!width || !height) return;
          const ratio = clampRatio(width, height);
          aspectRatioCache.set(uri, ratio);
          setAspectRatio(ratio);
        }}
        onDisplay={() => setIsLoading(false)}
        onError={() => setIsLoading(false)}
      />
      {isLoading ? <MediaLoadingOverlay size="large" /> : null}
    </View>
  );

  if (!onPress) return content;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  image: {
    width: "100%",
    height: "100%",
  },
});
