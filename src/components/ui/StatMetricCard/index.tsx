import React from "react";
import { View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Typography } from "@/utils/typography";
import type { T_STAT_METRIC_CARD } from "./types";

const StatMetricCard: React.FC<T_STAT_METRIC_CARD> = ({
  icon,
  iconColor,
  value,
  label,
}) => {
  return (
    <View className="bg-background-secondary rounded-2xl border border-border p-4 items-center flex-1">
      <Ionicons name={icon} size={32} color={iconColor} />
      <Typography.Heading2 className="text-primaryText mt-2 tabular-nums">
        {value}
      </Typography.Heading2>
      <Typography.Caption1 className="text-secondaryText mt-1">
        {label}
      </Typography.Caption1>
    </View>
  );
};

export default StatMetricCard;
