# BreakawayRoping.pro launch checklist

Branch `breakaway-launch-ready` (draft PR #3). Updated Dec 13, 2026 (PT).
Runs on the shared Rodeoapps.pro platform: shared Supabase project `xvqdxghqmgvsygaulzub`, BarrelConnect architecture, shared social layer and suite-wide Premium. Rodeo OS (the producer system) is not used.

## 1. Build health

| Check | Result |
|---|---|
| `npx tsc --noEmit` | 0 errors (was 2269) |
| `npm run lint` (eslint-config-expo 57) | 0 errors; 25 warnings. React Compiler advisories (set-state-in-effect, static-components, refs, preserve-manual-memoization) are warnings until those screens are refactored |
| `npm test` | 5/5 pass |
| Deno tests (`supabase/functions/_shared`) | 94/94 pass |
| `npx expo-doctor` | 21/21 checks pass |
| Stack | Expo SDK 57, React Native 0.86.3, React 19.2.3, TypeScript 6.0 (same as BarrelConnect) |

Not verified here: a device build (EAS), a run against the live database, or real store purchases. Those need the secrets and store setup below.

## 2. Screens (expo-router, `src/app`)

All routes below typecheck and every screen they load is reachable.

| Area | Routes | Status |
|---|---|---|
| Auth | auth/login, signup, forgot-password | Working (Supabase auth) |
| Tabs | index (feed), compete, events, horses, more, profile | Working |
| Social | reels, search, notifications, messages, messages/[userId], user/[userId], user/[userId]/connections | Working. Follow and message work across every Rodeoapps.pro app (shared tables). Profiles have Report / Block; the feed hides blocked users |
| AI Analysis | analyze | New breakaway result cards (score, run outcome, 7 phases, coded faults, strengths) and a credit line ("2 of 3 AI analyses left this month"). The server decides access, so free users get their monthly Quick Check |
| Walk-around | baseline, baseline/[baselineId] | Routed (Premium; enforced on the server). Linked from the analyze screen for Premium users |
| Premium | premium | react-native-iap: subscriptions for free users, analysis packs only for Premium, Restore |
| Coach / team | team-analysis/* | Breakaway's own; uses analyze-team-video (not on the suite pool yet) |
| Other | add-horse, horse/[horseId], event/[eventId], marketplace/*, directory/*, health, coaching, challenges, leaderboard, go-live, crhsr/*, settings, support, edit-profile | Working (typecheck clean); go-live needs Agora keys, marketplace needs Stripe keys |

Deleted on purpose: about 70 BarrelConnect screens copied in September that either duplicated a Breakaway screen (TabsHome, EventDetails, Login/Signup, Search, UserProfile, Messages*) or don't apply to breakaway (Hauling, Nutrition, Workout, VetRecords, Sponsors hub, TimeRuns with barrel fields, Settings* feature pages, BarrelConnect's VideoAnalysisContent). Unused support files from the bulk copy were removed too. The client-only PremiumGate is gone.

## 3. Purchases

- react-native-iap with server verification (same as BarrelConnect). RevenueCat removed (package, init, webhook).
- Default SKUs: `ra_suite_premium_monthly`, `ra_suite_premium_yearly`, `ra_suite_credits_1/5/10` (overridable with EXPO_PUBLIC_IAP_SUBSCRIPTION_SKUS / EXPO_PUBLIC_IAP_CREDIT_PACK_SKUS).
- `iap-verify-client-purchase` grants packs via `grant_suite_pack_credits` (app_key breakaway_roping). Free users get 403 premium_required, and the Premium screen only offers packs to Premium users.
- `google-play-rtdn` added for Play renewals and cancellations.
- Website prices are unchanged pending the owner's answer.

## 4. Edge functions

| Function | Status |
|---|---|
| analyze-video | Breakaway gate, 7 phases, 21 fault codes, run_outcome; user from JWT; reserve/commit/refund suite credits |
| analyze-baseline | Premium-only walk-around (horse height in hands as the scale) |
| iap-verify-client-purchase, iap-apple-webhook, google-play-rtdn | Server-verified purchases; suite pack grants |
| analyze-team-video, generate-team-report | Breakaway's own; move to the suite pool later |
| agora-token, send-push-notification, delete-user-account, daily-horse-view-digest, generate-daily-challenge, marketplace-checkout, create-*/confirm-* payments, send-coach-verification | Deploy to the shared project and smoke test |

## 5. Migrations (files only, nothing applied)

- Apply `2001_suite_ai_credits_and_breakaway.sql` to `xvqdxghqmgvsygaulzub` (staging first). It adds video_analyses.discipline, the breakaway faults, the suite pool (3 a month shared, 1 free Quick Check per app, UTC month), and Premium-only packs that freeze when Premium lapses.
- Do NOT apply Breakaway's own 001-007 or 1NNN files to the shared project. They duplicate BarrelConnect's schema, and 007 has a different video_analyses shape.

## 6. Still to do

1. Device test on iOS and Android (EAS dev build): upload, analysis, walk-around capture, purchases in sandbox.
2. Verify the remaining Breakaway queries against the shared schema. Posts and comments are fixed; check horses (`photo_url`), events, marketplace and messages columns against the live project.
3. Add Report on individual posts and comments. Profiles have it now; Apple 1.2 reviewers often check posts too.
4. Move team analysis (analyze-team-video) onto the suite credit pool.
5. Refactor the screens flagged by the React Compiler lint warnings, then turn those rules back to errors.
6. Shared components use BarrelConnect font names (Poppins). Load the fonts or map them to system fonts.

## 7. Secrets and keys (names only)

Supabase function secrets: OPENAI_API_KEY, GEMINI_API_KEY (optional), APPLE_ISSUER_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY, APPLE_BUNDLE_ID, GOOGLE_PLAY_SERVICE_ACCOUNT_JSON, GOOGLE_PLAY_PACKAGE_NAME, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, AGORA_APP_ID, AGORA_APP_CERTIFICATE, RESEND_API_KEY, Expo push access token. (SUPABASE_SERVICE_ROLE_KEY is provided by the platform.)
App (EAS): EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY, EXPO_PUBLIC_GOOGLE_MAPS_API_KEY, EXPO_PUBLIC_AGORA_APP_ID, EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY, EXPO_PUBLIC_IAP_SUBSCRIPTION_SKUS, EXPO_PUBLIC_IAP_CREDIT_PACK_SKUS, Firebase google-services.json and GoogleService-Info.plist.
Website (Vercel): the existing Resend waitlist variables.

## 8. Manual steps

1. Apply migration 2001, deploy the edge functions, and set the secrets.
2. Turn on credit enforcement once sandbox purchases verify (launch decision: on at launch).
3. App Store Connect and Play Console: create the shared subscription group (ra_suite_premium_monthly / yearly) and the consumables ra_suite_credits_1 / 5 / 10. Point Apple Server Notifications at iap-apple-webhook and Play RTDN (Pub/Sub) at google-play-rtdn.
4. Meta and TikTok app reviews, if social login or sharing is turned on.
5. Rotate the Android keystore that is in BarrelConnect's git history (commit 3b58f27, May 19, 2026). Don't rewrite history. Breakaway's history has none.
6. Merge the website PR and deploy it on Vercel.

## 9. What Haseeb needs for store submission

- Apple Developer and Play Console access, the bundle ID, and the EAS project (projectId in app.config.js).
- A new Android upload keystore (not BarrelConnect's) stored in EAS credentials.
- The secrets above in EAS and Supabase.
- Listing: name, subtitle, description (Free: 1 AI Quick Check a month; Premium: 3 full analyses a month shared across Rodeoapps.pro apps, walk-around, packs for Premium only), screenshots, and privacy, terms and support URLs (breakawayroping.pro), plus age rating and data-safety answers.
- Review notes: a Premium demo account, a sample breakaway clip, an explanation of the shared Rodeoapps.pro subscription, and where Report and Block are.
