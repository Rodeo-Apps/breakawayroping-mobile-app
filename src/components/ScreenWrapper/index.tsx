import React from "react";
import { T_SCREEN_WRAPPER } from "./types";
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
} from "react-native-reanimated";

const ScreenWrapper: React.FC<T_SCREEN_WRAPPER> = ({
  children,
  bgColor,
  withoutBPadding,
  withoutTPadding,
}) => {
  const insets = useSafeAreaInsets();
  return (
    <SafeAreaProvider className={`flex-1 ${bgColor || "bg-background"}`}>
      <Animated.View
        className={`flex-1 ${bgColor || "bg-background"}`}
        layout={LinearTransition}
        entering={FadeIn}
        exiting={FadeOut}
        style={{
          paddingTop: withoutTPadding ? 0 : insets.top,
          paddingBottom: withoutBPadding ? 0 : insets.bottom,
        }}
      >
        {children}
      </Animated.View>
    </SafeAreaProvider>
  );
};

export default ScreenWrapper;
