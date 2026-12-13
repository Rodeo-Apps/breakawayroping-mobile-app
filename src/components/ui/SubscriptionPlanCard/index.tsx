import React from "react";
import { View } from "react-native";
import Button from "@/components/ui/Button";
import { Typography } from "@/utils/typography";
import { getSubscriptionDisplayInfo } from "@/utils/subscriptionProductDisplay";
import type { T_SubscriptionPlanCard } from "./types";

const DetailRow: React.FC<{ label: string; value: string }> = ({
  label,
  value,
}) => (
  <View className="flex-row justify-between gap-x-3 items-start">
    <Typography.Body2 className="text-secondaryText shrink-0">
      {label}
    </Typography.Body2>
    <Typography.Body2 className="text-primaryText text-right flex-1">
      {value}
    </Typography.Body2>
  </View>
);

const SubscriptionPlanCard: React.FC<T_SubscriptionPlanCard> = ({
  product,
  loading = false,
  trialInfo,
  onSubscribe,
}) => {
  const { title, durationLabel, priceLabel, pricePerPeriodLabel } =
    getSubscriptionDisplayInfo(product);

  return (
    <View className="bg-background rounded-2xl border border-border overflow-hidden">
      {trialInfo?.hasTrial && (
        <View className="bg-primary px-4 py-2.5 items-center">
          <Typography.SubHeading2 className="text-white">
            🎉 {trialInfo.durationLabel} Free Trial
          </Typography.SubHeading2>
        </View>
      )}

      <View className="p-4 gap-y-3">
        <View className="gap-y-2">
          <Typography.SubHeading2 className="text-primaryText">
            {title}
          </Typography.SubHeading2>
          {!!product.description && (
            <Typography.Caption1 className="text-secondaryText">
              {product.description}
            </Typography.Caption1>
          )}
        </View>

        <View className="bg-background-secondary rounded-xl p-3 gap-y-2">
          <DetailRow label="Subscription length" value={durationLabel} />
          <DetailRow label="Price" value={trialInfo?.hasTrial ? `Free for ${trialInfo.durationLabel}, then ${priceLabel}` : priceLabel} />
          <DetailRow label="Renews every" value={durationLabel} />
        </View>

        <Typography.Heading3 className="text-primaryText">
          {trialInfo?.hasTrial ? `Free for ${trialInfo.durationLabel}` : pricePerPeriodLabel}
        </Typography.Heading3>
        {trialInfo?.hasTrial && (
          <Typography.Caption1 className="text-secondaryText">
            Then {pricePerPeriodLabel} · Cancel anytime
          </Typography.Caption1>
        )}

        <Button
          title={trialInfo?.hasTrial ? "Start Free Trial" : "Subscribe"}
          loading={loading}
          onPress={() => onSubscribe(product.id)}
        />
      </View>
    </View>
  );
};

export default SubscriptionPlanCard;
