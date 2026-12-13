/** NFR 2026 store offer. Not a Barrel Connect in-app `redeem_promo_code`. */
export const NFR_CODE = "NFR2026";
export const NFR_APPLE_APP_ID = "6759174928";
export const NFR_ROUTE = "/nfr";
export const NFR_PENDING_STORAGE_KEY = "nfr_campaign_pending";
export const NFR_WEB_HOSTS = ["barrelconnect.pro", "www.barrelconnect.pro"] as const;

/** Apple subscription Offer Code redeem URL — code is prefilled. */
export const NFR_APPLE_REDEEM_URL = `https://apps.apple.com/redeem?ctx=offercodes&id=${NFR_APPLE_APP_ID}&code=${NFR_CODE}`;

export const NFR_BULLETS = [
  "3 months of Barrel Connect Premium, free",
  "A payment method is required — you are not charged until the free period ends",
  "Cancel anytime in App Store or Google Play before it renews",
  "One offer per Apple ID or Google account",
] as const;

export const NFR_ANDROID_REDEEM_STEPS = [
  "On the next Google Play screen, tap the down arrow next to your payment method",
  "Tap Redeem",
  `Enter ${NFR_CODE}`,
  "Complete the purchase — a card is required; you will not be charged for 90 days",
] as const;

export const isNfrStoreCode = (code: string | null | undefined): boolean =>
  (code ?? "").trim().toUpperCase() === NFR_CODE;

export const isNfrCampaignUrl = (url: string | null | undefined): boolean => {
  if (!url) {
    return false;
  }

  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname
      .replace(/^\/--/, "")
      .replace(/\/+$/, "")
      .toLowerCase();
    const scheme = parsed.protocol.replace(":", "").toLowerCase();

    if (host === "nfr" || path === "/nfr" || path === "nfr") {
      return true;
    }

    if (scheme === "barrelconnect") {
      return host === "nfr" || path === "/nfr" || path === "nfr";
    }

    if ((NFR_WEB_HOSTS as readonly string[]).includes(host)) {
      return path === "/nfr";
    }

    return false;
  } catch {
    return /(?:barrelconnect:\/\/nfr)|(?:\/nfr(?:[/?#]|$))/i.test(url);
  }
};
