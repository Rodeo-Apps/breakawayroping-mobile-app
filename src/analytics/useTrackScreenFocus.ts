import { useCallback, useEffect, useRef } from "react";
import { useFocusEffect } from "expo-router";
import type { AnalyticsParams } from "./analytics";
import { logAnalyticsScreenView } from "./analytics";

/**
 * Logs a Firebase screen view when the hosting navigator screen gains focus.
 * Use in screen components (including Expo Router `app/*` targets).
 */
export function useTrackScreenFocus(
  feature: string,
  params?: AnalyticsParams,
): void {
  const paramsRef = useRef(params);
  useEffect(() => {
    paramsRef.current = params;
  });

  useFocusEffect(
    useCallback(() => {
      void logAnalyticsScreenView(
        feature.slice(0, 100),
        feature,
        paramsRef.current,
      );
    }, [feature]),
  );
}
