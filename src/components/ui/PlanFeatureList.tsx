import React from "react";
import { View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { Typography } from "@/utils/typography";

/**
 * What each plan actually includes. Keep in sync with the website pricing
 * section and analysis_credit_settings (migration 123). US prices; the store
 * cards above show the rider's local price.
 */
export const PLAN_TIERS: { name: string; price: string; features: string[] }[] = [
  {
    name: "Free",
    price: "$0",
    features: [
      "1 AI Quick Check a month",
      "Run log, up to 3 horse profiles and the community",
    ],
  },
  {
    name: "Premium",
    price: "$5.99/mo or $59.99/yr",
    features: [
      "3 full AI run analyses a month (turn-by-turn feedback with drills)",
      "Walk-around baselines for each horse",
      "Side-by-side video comparisons",
      "Unused monthly analyses do not roll over",
    ],
  },
  {
    name: "Analysis packs",
    price: "$0.99 for 1 · $3.99 for 5 · $6.99 for 10",
    features: ["Extra full analyses on any plan", "Pack credits never expire"],
  },
  {
    name: "Coach plans",
    price: "Team $29.99/mo · Program $69.99/mo",
    features: [
      "Team: up to 10 riders, 40 analyses a month shared",
      "Program: up to 30 riders, 120 analyses a month shared",
    ],
  },
];

export default function PlanFeatureList({ tiers = PLAN_TIERS }: { tiers?: typeof PLAN_TIERS }) {
  return (
    <View className="gap-y-3">
      {tiers.map((tier) => (
        <View key={tier.name} className="bg-background-secondary rounded-2xl p-4 gap-y-2">
          <View className="flex-row justify-between items-start gap-x-3">
            <Typography.SubHeading2 className="text-primaryText">{tier.name}</Typography.SubHeading2>
            <Typography.Caption1 className="text-secondaryText flex-1 text-right">{tier.price}</Typography.Caption1>
          </View>
          {tier.features.map((f) => (
            <View key={f} className="flex-row items-start gap-x-2">
              <Feather name="check" size={14} color="#16a34a" style={{ marginTop: 2 }} />
              <Typography.Caption1 className="text-secondaryText flex-1">{f}</Typography.Caption1>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
