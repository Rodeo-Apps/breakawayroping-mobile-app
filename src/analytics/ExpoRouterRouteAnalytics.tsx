import React, { useEffect, useRef } from "react";
import { usePathname } from "expo-router";
import { logAnalyticsEvent } from "./analytics";

/**
 * Fires once per Expo Router pathname change so routes without a dedicated
 * `useTrackScreenFocus` call still emit a `route_view` analytics event.
 */
export const ExpoRouterRouteAnalytics: React.FC = () => {
  const pathname = usePathname();
  const prev = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (pathname === prev.current) return;
    prev.current = pathname;
    const route = pathname || "/";
    void logAnalyticsEvent("route_view", { route: route.slice(0, 120) });
  }, [pathname]);

  return null;
};
