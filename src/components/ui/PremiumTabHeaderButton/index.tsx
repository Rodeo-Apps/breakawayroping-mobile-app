import React from "react";
import { Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useCSSVariable } from "uniwind";

type PremiumTabHeaderButtonProps = {
  onPress: () => void;
};

const PremiumTabHeaderButton: React.FC<PremiumTabHeaderButtonProps> = ({
  onPress,
}) => {
  const primaryText = useCSSVariable("--color-primaryText") as string;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Premium subscription. Opens your plan."
      className="w-10 h-10 rounded-full bg-background-secondary items-center justify-center"
    >
      <View className="relative">
        <Ionicons name="sparkles" size={20} color={primaryText} />
        <View className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-primary" />
      </View>
    </Pressable>
  );
};

export default PremiumTabHeaderButton;
