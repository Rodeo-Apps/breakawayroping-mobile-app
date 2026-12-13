/** Firebase Analytics (native). Safe no-op when the module is unavailable. */

export type AnalyticsParams = {
  [key: string]: string | number | boolean | null | undefined;
};

type AnalyticsModule = typeof import("@react-native-firebase/analytics");
type Analytics = ReturnType<AnalyticsModule["getAnalytics"]>;

let analyticsMod: AnalyticsModule | null | undefined;
let analyticsInstance: Analytics | null | undefined;

function loadAnalyticsModule(): AnalyticsModule | null {
  if (analyticsMod === null) return null;
  if (analyticsMod !== undefined) return analyticsMod;
  try {
    // Metro resolves native module; may throw on web or missing native build.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    analyticsMod = require("@react-native-firebase/analytics") as AnalyticsModule;
    return analyticsMod;
  } catch {
    analyticsMod = null;
    return null;
  }
}

function getAnalyticsInstance(): Analytics | null {
  if (analyticsInstance === null) return null;
  if (analyticsInstance !== undefined) return analyticsInstance;
  const mod = loadAnalyticsModule();
  if (!mod) {
    analyticsInstance = null;
    return null;
  }
  try {
    analyticsInstance = mod.getAnalytics();
    return analyticsInstance;
  } catch {
    analyticsInstance = null;
    return null;
  }
}

function sanitizeEventParams(
  params?: AnalyticsParams,
): Record<string, string | number> {
  if (!params) return {};
  const out: Record<string, string | number> = {};
  for (const [rawKey, rawVal] of Object.entries(params)) {
    if (rawVal === undefined || rawVal === null) continue;
    const key = rawKey.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 40);
    if (typeof rawVal === "number" && Number.isFinite(rawVal)) {
      out[key] = rawVal;
    } else if (typeof rawVal === "boolean") {
      out[key] = rawVal ? 1 : 0;
    } else {
      out[key] = String(rawVal).slice(0, 100);
    }
  }
  return out;
}

function firebaseSafeEventName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase();
  return cleaned.slice(0, 40) || "event";
}

export async function ensureAnalyticsCollectionEnabled(): Promise<void> {
  try {
    const mod = loadAnalyticsModule();
    const a = getAnalyticsInstance();
    if (!mod || !a) return;
    await mod.setAnalyticsCollectionEnabled(a, true);
  } catch {
    /* ignore */
  }
}

export async function logAnalyticsScreenView(
  screenName: string,
  screenClass?: string,
  _params?: AnalyticsParams,
): Promise<void> {
  const mod = loadAnalyticsModule();
  const a = getAnalyticsInstance();
  if (!mod || !a) return;
  try {
    const name = screenName.slice(0, 100);
    const cls = (screenClass || screenName).slice(0, 100);
    await mod.logScreenView(a, {
      screen_name: name,
      screen_class: cls,
    });
  } catch (e) {
    if (__DEV__) console.warn("[analytics] logScreenView", e);
  }
}

export async function logAnalyticsEvent(
  name: string,
  params?: AnalyticsParams,
): Promise<void> {
  const mod = loadAnalyticsModule();
  const a = getAnalyticsInstance();
  if (!mod || !a) return;
  try {
    mod.logEvent(a, firebaseSafeEventName(name), sanitizeEventParams(params));
  } catch (e) {
    if (__DEV__) console.warn("[analytics] logEvent", e);
  }
}

export async function setAnalyticsUserId(userId: string | null): Promise<void> {
  const mod = loadAnalyticsModule();
  const a = getAnalyticsInstance();
  if (!mod || !a) return;
  try {
    await mod.setUserId(a, userId ?? null);
  } catch (e) {
    if (__DEV__) console.warn("[analytics] setUserId", e);
  }
}

export async function trackInteraction(
  feature: string,
  action: string,
  params?: AnalyticsParams,
): Promise<void> {
  await logAnalyticsEvent("interaction", {
    feature: firebaseSafeEventName(feature).slice(0, 40),
    action: firebaseSafeEventName(action).slice(0, 40),
    ...params,
  });
}

export function logAuthError(eventName: string, error: unknown): void {
  const message =
    error instanceof Error ? error.message : String(error ?? "unknown");
  void logAnalyticsEvent(firebaseSafeEventName(eventName), {
    message: message.slice(0, 120),
  });
}
