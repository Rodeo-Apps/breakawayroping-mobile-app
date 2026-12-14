# IAP Backend Setup (Supabase + App Store)

## 1) Deploy migration

Apply the shared project's IAP migrations (BarrelConnect), then `2001_suite_ai_credits_and_breakaway.sql`. Do not apply Breakaway's own `1046_iap_subscriptions.sql`.

This creates:
- `iap_events`
- `iap_subscriptions`
- `iap_transactions`
- `sync_profile_premium_from_iap(uuid)` RPC

## 2) Set Edge Function secrets

Set these in Supabase project secrets:

- `APPLE_ISSUER_ID`
- `APPLE_KEY_ID`
- `APPLE_PRIVATE_KEY` (full `.p8` content; `\n` escaped is supported)
- `APPLE_BUNDLE_ID` (example: `com.breakawayroping.app`)
- `APPLE_ALLOWED_SUBSCRIPTION_SKUS` (comma-separated)

Example:
- `ra_suite_premium_monthly,ra_suite_premium_yearly` (legacy `bc_*` ids keep working)

## 3) Deploy Edge Functions

- `iap-verify-client-purchase`
- `iap-apple-webhook`

Functions are self-contained so they can be pasted/deployed in Supabase Dashboard without local shared-module imports.

## 4) Configure App Store Server Notifications V2

In App Store Connect for your app:

- Enable **App Store Server Notifications V2**
- Set the server URL to:
  - `https://<PROJECT-REF>.supabase.co/functions/v1/iap-apple-webhook`

## 5) Frontend expectations

Frontend now:
- sends `appAccountToken` with purchases (Supabase user id UUID)
- calls `iap-verify-client-purchase` after purchase and during restore/history sync
- still has local store fallback entitlement sync when backend endpoint is unavailable

## 6) Test matrix

- New purchase
- Restore purchases
- Resubscribe after cancel/expiry
- Expiry/revoke/refund via App Store test notifications
- Verify `profiles.is_premium` and `profiles.premium_expires_at` update correctly

## 7) Store products and prices (same as BarrelConnect)

One suite subscription works across every Rodeoapps.pro app. Prices are set in the stores, not in code; the app shows the store's localized `displayPrice`.

| Product ID | Type | Price (USD) |
|---|---|---|
| `ra_suite_premium_monthly` | Auto-renewing subscription | $5.99 / month |
| `ra_suite_premium_yearly` | Auto-renewing subscription | $59.99 / year |
| `ra_suite_credits_1` | Consumable, 1 analysis | $0.99 |
| `ra_suite_credits_5` | Consumable, 5 analyses | $3.99 |
| `ra_suite_credits_10` | Consumable, 10 analyses | $6.99 |

Analysis packs are sold only to Premium members and are usable in any Rodeoapps.pro app. Pack prices match BarrelConnect's `bc_credits_1` ($0.99), `bc_credits_5` ($3.99) and `bc_credits_10` ($6.99).
