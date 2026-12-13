import React from "react";
import { Pressable, View } from "react-native";
import { T_ICON_TABS } from "./types";

const IconTabs: React.FC<T_ICON_TABS> = ({ options, selected, onChange }) => {
  return (
    <View className="flex-row items-center gap-x-2 bg-background-secondary rounded-full p-1 self-start">
      {options.map((option) => {
        const isActive = selected === option.value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            className={`w-11 h-11 rounded-full items-center justify-center ${
              isActive ? "bg-primary" : "bg-transparent"
            }`}
          >
            {option.renderIcon(isActive)}
          </Pressable>
        );
      })}
    </View>
  );
};

export default IconTabs;

