import React from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Typography } from "@/utils/typography";
import { useCSSVariable } from "uniwind";
import type { T_SCROLLABLE_TABS } from "./types";

/**
 * Same visual language as TopTabs: pill track on `bg-background-secondary`, active segment
 * `bg-primary` with `text-onPrimary`. Uses a horizontal ScrollView so tabs can scroll
 * instead of each using `flex-1`.
 */
const ScrollableTabs: React.FC<T_SCROLLABLE_TABS> = ({
  options,
  selected,
  onChange,
  className,
}) => {
  const onPrimaryColor = useCSSVariable("--color-onPrimary") as string;
  const secondaryTextColor = useCSSVariable("--color-secondaryText") as string;

  return (
    <View className={`gap-y-2 ${className ?? ""}`}>
      <View className="bg-background-secondary rounded-full p-1 overflow-hidden">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="flex-row items-center gap-x-2"
        >
          {options.map((opt) => {
            const active = selected === opt.value;
            return (
              <Pressable
                key={opt.value}
                onPress={() => onChange(opt.value)}
                className={`flex-row shrink-0 items-center justify-center gap-x-2 rounded-full px-4 py-2.5 ${
                  active ? "bg-primary" : "bg-transparent"
                }`}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                {opt.icon ? (
                  <Ionicons
                    name={opt.icon}
                    size={18}
                    color={active ? onPrimaryColor : secondaryTextColor}
                  />
                ) : null}
                <Typography.SubHeading2
                  className={active ? "text-onPrimary" : "text-secondaryText"}
                >
                  {opt.label}
                </Typography.SubHeading2>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );
};

export default ScrollableTabs;
