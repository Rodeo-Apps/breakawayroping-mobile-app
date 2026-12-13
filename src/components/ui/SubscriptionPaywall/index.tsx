import React from "react";
import { Linking, View } from "react-native";
import { router } from "expo-router";
import Button from "@/components/ui/Button";
import { Typography } from "@/utils/typography";
import { hasIapSkuConfiguration } from "@/services/iapService";
import type { T_SubscriptionPaywall } from "./types";

const SubscriptionPaywall: React.FC<T_SubscriptionPaywall> = ({
  title,
  description,
}) => {
  return (
    <View className="w-full px-5 py-6 gap-y-6 justify-center">
      <View className="bg-background-secondary rounded-2xl p-4 gap-y-3">
        <Typography.SubHeading1 className="text-primaryText text-center">
          {title}
        </Typography.SubHeading1>
        <Typography.Body2 className="text-secondaryText text-center">
          {description}
        </Typography.Body2>
      </View>
      {hasIapSkuConfiguration() ? (
        <Button
          title="View plans and pricing"
          onPress={() => router.push("/subscription-plans")}
        />
      ) : (
        <Typography.Caption1 className="text-secondaryText text-center">
          In-app purchases are not configured on this build.
        </Typography.Caption1>
      )}
      <View className="flex-row justify-center gap-x-4 pt-1">
        <Typography.Caption1
          className="text-primary underline"
          textProps={{
            onPress: () => Linking.openURL("https://barrelconnect.pro/terms"),
          }}
        >
          Terms of Service
        </Typography.Caption1>
        <Typography.Caption1 className="text-secondaryText">
          |
        </Typography.Caption1>
        <Typography.Caption1
          className="text-primary underline"
          textProps={{
            onPress: () => Linking.openURL("https://barrelconnect.pro/privacy"),
          }}
        >
          Privacy Policy
        </Typography.Caption1>
      </View>
    </View>
  );
};

export default SubscriptionPaywall;
