import React from "react";
import { ActivityIndicator, View } from "react-native";
import type { T_MEDIA_LOADING_OVERLAY } from "./types";

const PRIMARY = "#52b2cf";

const MediaLoadingOverlay: React.FC<T_MEDIA_LOADING_OVERLAY> = ({
  size = "small",
  tone = "light",
}) => {
  return (
    <View
      pointerEvents="none"
      className={`absolute inset-0 items-center justify-center ${
        tone === "dark" ? "bg-black/35" : "bg-background-secondary/70"
      }`}
    >
      <ActivityIndicator size={size} color={PRIMARY} />
    </View>
  );
};

export default MediaLoadingOverlay;
