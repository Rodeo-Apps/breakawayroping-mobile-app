import React from "react";
import { Pressable, View } from "react-native";
import { Typography } from "@/utils/typography";
import { T_TOP_TABS } from "./types";

const TopTabs: React.FC<T_TOP_TABS> = ({ options, selected, onChange }) => {
  return (
    <View className="gap-y-2">
      <View className="flex-row items-center gap-x-2 bg-background-secondary rounded-full p-1">
        {options.map((option) => {
          const isActive = selected === option.value;
          return (
            <Pressable
              key={option.value}
              onPress={() => onChange(option.value)}
              className={`flex-1 items-center justify-center rounded-full py-2.5 ${
                isActive ? "bg-primary" : "bg-transparent"
              }`}
            >
              <Typography.SubHeading2
                className={isActive ? "text-onPrimary" : "text-secondaryText"}
              >
                {option.label}
              </Typography.SubHeading2>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

export default TopTabs;
