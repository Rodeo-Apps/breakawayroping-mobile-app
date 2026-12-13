import React from "react";
import { Image, Linking, Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useCSSVariable } from "uniwind";
import { Typography } from "@/utils/typography";
import type { T_SPONSOR_LOGO_CARD } from "./types";

const SponsorLogoCard: React.FC<T_SPONSOR_LOGO_CARD> = ({
  name,
  logoUrl,
  description,
  websiteUrl,
  onPress,
}) => {
  const secondary = useCSSVariable("--color-secondaryText") as string;

  const open = () => {
    if (onPress) {
      onPress();
      return;
    }
    if (websiteUrl) void Linking.openURL(websiteUrl);
  };

  return (
    <Pressable
      onPress={websiteUrl || onPress ? open : undefined}
      className="bg-background p-4 rounded-2xl border border-border flex-row items-center gap-x-3 active:opacity-90"
      accessibilityRole={websiteUrl || onPress ? "link" : undefined}
    >
      <View className="w-14 h-14 rounded-2xl overflow-hidden bg-background-secondary items-center justify-center">
        {logoUrl ? (
          <Image source={{ uri: logoUrl }} className="w-full h-full" />
        ) : (
          <Ionicons name="business-outline" size={24} color={secondary} />
        )}
      </View>
      <View className="flex-1 gap-y-1 min-w-0">
        <Typography.SubHeading2 className="text-primaryText" textProps={{ numberOfLines: 1 }}>
          {name}
        </Typography.SubHeading2>
        {description ? (
          <Typography.Caption1 className="text-secondaryText" textProps={{ numberOfLines: 2 }}>
            {description}
          </Typography.Caption1>
        ) : null}
      </View>
      {websiteUrl ? (
        <Ionicons name="open-outline" size={18} color={secondary} />
      ) : null}
    </Pressable>
  );
};

export default SponsorLogoCard;
