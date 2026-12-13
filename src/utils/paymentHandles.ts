import { Linking, Share } from "react-native";
import { showAlert } from "@/utils/toast";
import type { T_ATHLETE_PAYMENT_HANDLES } from "@/services/supabase/rideBoostTypes";
import type { T_BOOST_PAYMENT_METHOD } from "@/services/supabase/rideBoostTypes";

export function stripHandlePrefix(value: string): string {
  return value.trim().replace(/^[@$]+/, "");
}

export function normalizePaypalMeUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const handle = stripHandlePrefix(trimmed.replace(/^paypal\.me\//i, ""));
  return handle ? `https://paypal.me/${handle}` : "";
}

export function hasAnyPaymentHandle(handles: T_ATHLETE_PAYMENT_HANDLES | null | undefined): boolean {
  if (!handles) return false;
  return Boolean(
    handles.venmo_handle?.trim() ||
      handles.cashapp_tag?.trim() ||
      handles.paypal_me_url?.trim(),
  );
}

export function paymentDeepLink(
  method: T_BOOST_PAYMENT_METHOD,
  handles: T_ATHLETE_PAYMENT_HANDLES,
): string | null {
  if (method === "venmo") {
    const handle = stripHandlePrefix(handles.venmo_handle ?? "");
    return handle ? `https://venmo.com/u/${encodeURIComponent(handle)}` : null;
  }
  if (method === "cashapp") {
    const tag = stripHandlePrefix(handles.cashapp_tag ?? "");
    return tag ? `https://cash.app/$${encodeURIComponent(tag)}` : null;
  }
  const url = normalizePaypalMeUrl(handles.paypal_me_url ?? "");
  return url || null;
}

export function displayHandle(
  method: T_BOOST_PAYMENT_METHOD,
  handles: T_ATHLETE_PAYMENT_HANDLES,
): string {
  if (method === "venmo") return stripHandlePrefix(handles.venmo_handle ?? "");
  if (method === "cashapp") {
    const tag = stripHandlePrefix(handles.cashapp_tag ?? "");
    return tag ? `$${tag}` : "";
  }
  return handles.paypal_me_url?.trim() || "";
}

export async function openOrSharePaymentLink(url: string, fallbackText: string) {
  try {
    const canOpen = await Linking.canOpenURL(url);
    if (canOpen) {
      await Linking.openURL(url);
      return;
    }
  } catch {
    // Fall through to share/copy.
  }
  try {
    await Share.share({ message: fallbackText || url });
  } catch {
    showAlert("Could not open the payment app. Copy the handle and pay there.", "warning");
  }
}
