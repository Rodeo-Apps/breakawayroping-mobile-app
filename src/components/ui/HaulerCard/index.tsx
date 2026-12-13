import React from "react";
import { Ionicons } from "@expo/vector-icons";
import { Image, Pressable, Text, View } from "react-native";
import { useCSSVariable } from "uniwind";
import { Typography } from "@/utils/typography";
import type { T_HAULER_CARD } from "./types";
import { formatHaulerLocation } from "@/utils/haulerLocation";

const priceSymbol = (range: string) => {
  switch (range) {
    case "low":
      return "$";
    case "medium":
      return "$$";
    case "high":
      return "$$$";
    default:
      return "$";
  }
};

const StarRow: React.FC<{ rating: number }> = ({ rating }) => {
  const muted = useCSSVariable("--color-secondaryText") as string;
  const star = "#fbbf24";
  return (
    <View className="flex-row items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((starN) => (
        <Ionicons
          key={starN}
          name={
            starN <= rating
              ? "star"
              : starN - 0.5 <= rating
                ? "star-half"
                : "star-outline"
          }
          size={14}
          color={starN <= rating + 0.49 ? star : muted}
        />
      ))}
    </View>
  );
};

const HaulerCard: React.FC<T_HAULER_CARD> = ({
  hauler,
  onPress,
  onLongPress,
}) => {
  const secondary = useCSSVariable("--color-secondaryText") as string;

  const trailerPreview = hauler.trailer_types.slice(0, 2).join(", ");

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      className="bg-background-secondary rounded-2xl border border-border mb-3 overflow-hidden active:opacity-90"
    >
      <View className="p-4 flex-row gap-3">
        <View className="w-14 h-14 rounded-2xl overflow-hidden bg-primary/15 items-center justify-center shrink-0">
          {hauler.cover_image_url ? (
            <Image
              source={{ uri: hauler.cover_image_url }}
              className="w-full h-full"
              resizeMode="cover"
            />
          ) : (
            <Ionicons name="car-sport" size={28} color={secondary} />
          )}
        </View>
        <View className="flex-1 min-w-0">
          <View className="flex-row items-center gap-1.5 flex-wrap">
            <Typography.SubHeading2
              className="text-primaryText"
              textProps={{ numberOfLines: 1 }}
            >
              {hauler.business_name}
            </Typography.SubHeading2>
            {hauler.is_verified ? (
              <Ionicons name="checkmark-circle" size={18} color="#10b981" />
            ) : null}
          </View>
          <Typography.Body2
            className="text-secondaryText mt-0.5"
            textProps={{ numberOfLines: 2 }}
          >
            {formatHaulerLocation(hauler)}
          </Typography.Body2>
          <View className="flex-row items-center gap-2 mt-1 flex-wrap">
            <StarRow rating={hauler.average_rating} />
            <Typography.Caption1 className="text-secondaryText">
              ({hauler.total_reviews})
            </Typography.Caption1>
            <Typography.Caption1 className="text-primaryText font-medium">
              {priceSymbol(hauler.price_range)}
            </Typography.Caption1>
          </View>
        </View>
      </View>

      <View className="px-4 pb-4 flex-row flex-wrap gap-x-4 gap-y-2">
        {!!trailerPreview && (
          <View className="flex-row items-center gap-1.5">
            <Ionicons name="car-outline" size={16} color={secondary} />
            <Typography.Caption1
              className="text-secondaryText capitalize"
              textProps={{ numberOfLines: 1 }}
            >
              {trailerPreview}
            </Typography.Caption1>
          </View>
        )}
        <View className="flex-row items-center gap-1.5">
          <Ionicons name="people-outline" size={16} color={secondary} />
          <Typography.Caption1 className="text-secondaryText">
            Up to {hauler.capacity} horses
          </Typography.Caption1>
        </View>
      </View>

      {hauler.service_area_states.length > 0 ? (
        <View className="mx-4 mb-4 pt-3 border-t border-border">
          <Text className="text-xs font-oxygen-regular text-secondaryText">
            <Text className="text-primaryText font-poppins-medium">Services: </Text>
            {hauler.service_area_states.slice(0, 6).join(", ")}
            {hauler.service_area_states.length > 6 ? "…" : ""}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
};

export default HaulerCard;
