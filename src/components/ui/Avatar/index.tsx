import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Feather } from "@expo/vector-icons";
import { useCSSVariable } from "uniwind";
import { T_AVATAR } from "./types";
import { Typography } from "@/utils/typography";
import { supabase } from "@/lib/supabase";
import MediaLoadingOverlay from "@/components/ui/MediaLoadingOverlay";

const Avatar: React.FC<T_AVATAR> = ({ uri, name, className }) => {
  const [hasImageError, setHasImageError] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const primaryTextColor = useCSSVariable("--color-primaryText") as string;

  const initials = useMemo(() => {
    if (!name?.trim()) return "";
    const parts = name.trim().split(/\s+/).slice(0, 2);
    return parts.map((part) => part.charAt(0).toUpperCase()).join("");
  }, [name]);

  const resolvedUri = useMemo(() => {
    if (!uri) return null;
    if (uri.startsWith("http://") || uri.startsWith("https://")) return uri;
    const { data } = supabase.storage.from("avatars").getPublicUrl(uri);
    return data?.publicUrl || null;
  }, [uri]);

  // Reset image state when the source changes (adjust state during render
  // instead of in an effect, per React guidance).
  const [shownUri, setShownUri] = useState(resolvedUri);
  if (shownUri !== resolvedUri) {
    setShownUri(resolvedUri);
    setHasImageError(false);
    setIsLoading(!!resolvedUri);
  }

  useEffect(() => {
    if (!isLoading) return;
    const timeout = setTimeout(() => setIsLoading(false), 8000);
    return () => clearTimeout(timeout);
  }, [isLoading, resolvedUri]);

  const shouldRenderImage = !!resolvedUri && !hasImageError;

  return (
    <View
      className={`relative ${className ? className : "w-10 h-10"} rounded-full items-center justify-center bg-background overflow-hidden`}
    >
      {shouldRenderImage ? (
        <>
          <Image
            source={{ uri: resolvedUri }}
            contentFit="cover"
            cachePolicy="memory-disk"
            recyclingKey={resolvedUri}
            style={styles.image}
            onLoad={() => setIsLoading(false)}
            onDisplay={() => setIsLoading(false)}
            onError={() => {
              setIsLoading(false);
              setHasImageError(true);
            }}
          />
          {isLoading ? <MediaLoadingOverlay /> : null}
        </>
      ) : initials ? (
        <Typography.SubHeading2 className="text-primaryText">
          {initials}
        </Typography.SubHeading2>
      ) : (
        <Feather name="user" size={24} color={primaryTextColor} />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  image: {
    width: "100%",
    height: "100%",
  },
});

export default Avatar;
