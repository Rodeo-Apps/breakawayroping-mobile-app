import React from "react";
import { Pressable, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { router } from "expo-router";
import { useCSSVariable } from "uniwind";
import { useAuth } from "@/provider/AuthProvider";
import { hasActivePremiumAccess } from "@/utils/premiumEntitlement";
import PremiumTabHeaderButton from "@/components/ui/PremiumTabHeaderButton";
import { useNotifications } from "@/services/supabase/useNotifications";
import { Typography } from "@/utils/typography";

type T_TAB_LEFT_ICON = React.ComponentProps<typeof Feather>["name"];
type T_TAB_RIGHT_VARIANT = "none" | "menu";

export const useTabStackHeader = (
  leftIcon: T_TAB_LEFT_ICON,
  rightVariant: T_TAB_RIGHT_VARIANT = "none",
) => {
  const { profile } = useAuth();
  const primaryText = useCSSVariable("--color-primaryText") as string;
  const showPremiumHeader = hasActivePremiumAccess(profile);
  const { unreadCount } = useNotifications();

  return {
    headerShadowVisible: false,
    headerTitle: "Barrel Connect",
    headerTitleAlign: "center" as const,
    headerLeft: () => (
      <Pressable
        onPress={() => router.push("/create")}
        className="w-10 h-10 rounded-full bg-background-secondary items-center justify-center"
      >
        <Feather name={leftIcon} size={20} color={primaryText} />
      </Pressable>
    ),
    headerRight: () => (
      <View className="flex-row items-center gap-x-2">
        {showPremiumHeader ? (
          <PremiumTabHeaderButton
            onPress={() => router.push("/subscription-manage")}
          />
        ) : null}
        <Pressable
          onPress={() => router.push("/search")}
          className="w-10 h-10 rounded-full bg-background-secondary items-center justify-center"
          accessibilityLabel="Search users"
        >
          <Feather name="search" size={20} color={primaryText} />
        </Pressable>
        <Pressable
          onPress={() => router.push("/notifications")}
          className="w-10 h-10 rounded-full bg-background-secondary items-center justify-center"
          accessibilityLabel="Notifications"
        >
          <Feather name="bell" size={20} color={primaryText} />
          {unreadCount > 0 && (
            <View className="absolute top-0 right-0 min-w-4 h-4 rounded-full bg-danger items-center justify-center px-0.5">
              <Typography.Caption1 className="text-white" textProps={{ numberOfLines: 1 }}>
                {unreadCount > 99 ? "99+" : unreadCount}
              </Typography.Caption1>
            </View>
          )}
        </Pressable>
        {rightVariant === "menu" && (
          <Pressable
            onPress={() => router.push("/settings")}
            className="w-10 h-10 rounded-full bg-background-secondary items-center justify-center"
          >
            <Feather name="menu" size={20} color={primaryText} />
          </Pressable>
        )}
      </View>
    ),
  };
};
