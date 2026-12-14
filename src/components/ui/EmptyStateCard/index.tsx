import React from "react";
import { View } from "react-native";
import { Typography } from "@/utils/typography";
import { T_EMPTY_STATE } from "./types";

const EmptyState: React.FC<T_EMPTY_STATE> = ({ icon, message, className }) => {
  return (
    <View
      className={`flex-1 items-center justify-center px-5 py-6 gap-y-2 ${className ?? ""}`}
    >
      {icon}
      <Typography.Body2 className="text-secondaryText text-center">
        {message}
      </Typography.Body2>
    </View>
  );
};

export default EmptyState;
