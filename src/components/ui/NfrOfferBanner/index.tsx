import React from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { Typography } from "@/utils/typography";
import { NFR_CODE, NFR_ROUTE } from "@/constants/nfrCampaign";
import type { NfrOfferBannerProps } from "./types";

const NfrOfferBanner: React.FC<NfrOfferBannerProps> = ({ compact = false }) => {
  return (
    <Pressable
      onPress={() => router.push(NFR_ROUTE as never)}
      className="bg-primary rounded-2xl p-4 gap-y-2"
    >
      <View className="flex-row items-center gap-x-3">
        <Feather name="gift" size={20} color="white" />
        <Typography.SubHeading2 className="text-white flex-1">
          NFR 2026
        </Typography.SubHeading2>
        <Feather name="chevron-right" size={20} color="white" />
      </View>
      <Typography.Body2 className="text-white opacity-90">
        {compact
          ? `Get 3 months of Premium free. Use ${NFR_CODE} at the store — not as an in-app promo.`
          : `Great meeting you at NFR. Get 3 months of Premium free with ${NFR_CODE}.`}
      </Typography.Body2>
    </Pressable>
  );
};

export default NfrOfferBanner;
