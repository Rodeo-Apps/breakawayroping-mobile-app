# BreakawayRoping.pro launch checklist

Branch `breakaway-launch-ready` (draft PR #3). Updated Dec 13, 2026 (PT).
Runs on the shared Rodeoapps.pro platform: shared Supabase project `xvqdxghqmgvsygaulzub`, BarrelConnect architecture, shared social layer and suite-wide Premium. Rodeo OS (the producer system) is not used.

## 1. Build health

| Check | Result |
|---|---|
| `npx tsc --noEmit` | 0 errors (was 2269) |
| `npm run lint` (eslint-config-expo 57) | 0 errors, 0 warnings, with the React Compiler rules (set-state-in-effect, static-components, refs, preserve-manual-memoization) back at error level. Fetch-on-mount effects use the `useLoadEffect` hook (src/hooks/useLoadEffect.ts); it is the standard load pattern, and it keeps the rule satisfied without removing the effect |
| `npm test` | 5/5 pass |
| Deno tests (`supabase/functions/_shared`) | 102/102 pass. The two team functions were also type-checked with `deno check`. The only errors left come from the untyped Supabase client (the same pattern BarrelConnect ships) |
| `npx expo-doctor` | 21/21 checks pass |
| Stack | Expo SDK 57, React Native 0.86.3, React 19.2.3, TypeScript 6.0 (same as BarrelConnect) |

Not verified here: a device build (EAS), a run against the live database, or real store purchases. Those need the secrets and store setup below.

## 2. Screens (expo-router, `src/app`)

All routes below typecheck and every screen they load is reachable.

| Area | Routes | Status |
|---|---|---|
| Auth | auth/login, signup, forgot-password | Working (Supabase auth) |
| Tabs | index (feed), compete, events, horses, more, profile | Working |
| Social | reels, search, notifications, messages, messages/[userId], user/[userId], user/[userId]/connections | Working. Follow and message work across every Rodeoapps.pro app (shared tables). Report on individual posts, comments, profiles and groups (shared `user_reports` + `report_reason_options`, same as BarrelConnect); Block (`user_blocks`) hides the user's posts and removes the follow |
| AI Analysis | analyze | New breakaway result cards (score, run outcome, 7 phases, coded faults, strengths) and a credit line ("2 of 3 AI analyses left this month"). The server decides access, so free users get their monthly Quick Check |
| Walk-around | baseline, baseline/[baselineId] | Routed (Premium; enforced on the server). Linked from the analyze screen for Premium users |
| Premium | premium | react-native-iap: subscriptions for free users, analysis packs only for Premium, Restore |
| Coach / team | team-analysis/*, join-team, sponsor-code, crhsr/* | Now BarrelConnect's own screens, routes and services, so teams, join codes, sponsored seats, rosters, trend and compare work on the same shared tables. Fault labels and wording are breakaway. Coach mode inside Analyze is replaced by a link to team analysis |
| Other | add-horse, horse/[horseId], event/[eventId], marketplace/*, directory/*, health, coaching, challenges, leaderboard, go-live, crhsr/*, settings, support, edit-profile | Working (typecheck clean); go-live needs Agora keys; fonts: the 12 Poppins/Oxygen/Ubuntu files are bundled and loaded at start, as in BarrelConnect, marketplace needs Stripe keys |

Deleted on purpose: about 70 BarrelConnect screens copied in September that either duplicated a Breakaway screen (TabsHome, EventDetails, Login/Signup, Search, UserProfile, Messages*) or don't apply to breakaway (Hauling, Nutrition, Workout, VetRecords, Sponsors hub, TimeRuns with barrel fields, Settings* feature pages, BarrelConnect's VideoAnalysisContent). Unused support files from the bulk copy were removed too. The client-only PremiumGate is gone.

## 3. Purchases

- react-native-iap with server verification (same as BarrelConnect). RevenueCat removed (package, init, webhook).
- Default SKUs: `ra_suite_premium_monthly`, `ra_suite_premium_yearly`, `ra_suite_credits_1/5/10` (overridable with EXPO_PUBLIC_IAP_SUBSCRIPTION_SKUS / EXPO_PUBLIC_IAP_CREDIT_PACK_SKUS).
- `iap-verify-client-purchase` grants packs via `grant_suite_pack_credits` (app_key breakaway_roping). Free users get 403 premium_required, and the Premium screen only offers packs to Premium users.
- `google-play-rtdn` added for Play renewals and cancellations.
- Pricing (owner decision, Dec 13): same as BarrelConnect. Suite Premium $5.99/month and $59.99/year; analysis packs $0.99 (1), $3.99 (5), $6.99 (10), Premium members only. Product IDs `ra_suite_premium_monthly`, `ra_suite_premium_yearly`, `ra_suite_credits_1/_5/_10`. Prices are set in the stores; the app shows the store price and has no hardcoded prices. The website now shows these prices.

## 4. Edge functions

| Function | Status |
|---|---|
| breakaway-analyze-video | Breakaway gate, 7 phases, 21 fault codes, run_outcome; user from JWT; reserve/commit/refund suite credits |
| breakaway-analyze-baseline | Premium-only walk-around (horse height in hands as the scale) |
| iap-verify-client-purchase, iap-apple-webhook, google-play-rtdn | SHARED with BarrelConnect (same slugs). Superset of the live code: suite pack grants, and APPLE_BUNDLE_ID / GOOGLE_PLAY_PACKAGE_NAME accept comma-separated lists (one per app). Deploy only AFTER 2001 is applied and both env lists include both apps. |
| breakaway-analyze-team-video, breakaway-generate-team-report | Ported from BarrelConnect: breakaway gate, fault codes and phases (`team_videos` + `run_analysis_results` + `team_analysis_reports`). Spend the **coach team pool** (Coach Team 40 / Coach Program 120 a month), never the personal 3-a-month pool. Each team spend is stamped with app_key `breakaway_roping` (migration 2002) |
| agora-token, send-push-notification, delete-user-account, daily-horse-view-digest, generate-daily-challenge, marketplace-checkout, create-*/confirm-* payments, send-coach-verification | Deploy to the shared project and smoke test |

## 5. Migrations (files only, nothing applied)

- Apply, in this order, to `xvqdxghqmgvsygaulzub` (staging first): `2001_suite_ai_credits_and_breakaway.sql`, `005_rule_sets_and_scoring_seed.sql`, `2002_suite_team_pools_events_discipline.sql`. 005 now creates `breakaway_runs` itself if it is missing, so no other Breakaway migration is needed. 2001 adds video_analyses.discipline, the breakaway faults, the suite pool (3 a month shared, 1 free Quick Check per app, UTC month), and Premium-only packs that freeze when Premium lapses.
- 2002 adds `rodeo_events.discipline` (NULL = untagged; Breakaway shows only events tagged breakaway_roping, so the existing barrel/WPRA rows stay out), app_key tracking for team-pool spends (`tag_team_ledger_app_key`) and a `suite_team_pool_usage` view. Team pools stay BarrelConnect's: they are keyed by team, so one team's 40 / 120 a month is shared by every app.
- Do NOT apply Breakaway's own 001-004, 006-007 or 1NNN files to the shared project. They duplicate BarrelConnect's schema, and 007 has a different video_analyses shape.

### Edge function slugs (important)
The four discipline functions are named **breakaway-analyze-video, breakaway-analyze-baseline, breakaway-analyze-team-video, breakaway-generate-team-report** on purpose. The shared project already runs BarrelConnect's functions under the plain names (analyze-video v62, analyze-team-video v25, ...). Deploying Breakaway's versions under those names would replace BarrelConnect's barrel analysis. Do not deploy the other copied functions (agora-token, payments, push, delete-user-account, ...) from this repo; they already run live from BarrelConnect and are identical in purpose.

### Applying the suite migrations (verified read-only against the live project, 2026-12-14)
- Order: 2001, then 005, then 2002. Each is one transaction and idempotent. Optional: 2003 (security fix, see its header).
- Credit enforcement is already ON live. After 2001, Breakaway and BarrelConnect share one ledger but not one set of rules: BarrelConnect's spend_analysis_credit / _analysis_credit_summary count every included spend row (including Breakaway's reserved rows, with no stale-reservation expiry, no app_key) and anchor Premium periods to the billing day, while the suite functions use a UTC calendar month. Until BarrelConnect moves to reserve/commit, a user's allowance can read differently in the two apps. Move BarrelConnect to the suite functions in the same release window.
- Only ra_suite_credits_* are created by 2001; the live products are bc_credits_*. Store products (ra_suite_premium_monthly / yearly and the three packs) must exist in App Store Connect and Play before purchases work. Premium itself is SKU-agnostic: any active iap_subscriptions row sets profiles.is_premium.

## 6. Schema audit against BarrelConnect's migrations

Checked every table the app reads or writes against the shared schema (BarrelConnect migrations 001-126). Fixed:
- profiles: `name` (not full_name), selected with an alias; premium comes from `resolve_suite_entitlement` (fallback `is_premium` / `has_lifetime_access` / `premium_expires_at`); coach and school from verified `school_staff`. Sign-up sends both `name` and `full_name`.
- horses: `primary_photo` (not photo_url). events: now the shared `rodeo_events` (published, upcoming or live, tagged breakaway_roping). coaching_bookings: no coach_id. posts, post_comments, messages, marketplace_listings, listing_photos, user_blocks, user_reports: already matched.
- One auth provider now. The copied BarrelConnect screens had their own second provider, which would have crashed at runtime.
- Also fixed a bug in the shared `signAll` helper (the frame-signing arguments were out of order, so frames would not have signed). BarrelConnect's copy has the same bug and was not touched, since it is read-only here.
- Still Breakaway-only tables: `breakaway_runs`, `rule_sets`, `rule_set_entries` (all created by 005).

## 7. Still to do

1. Device test on iOS and Android (EAS dev build): upload, analysis, walk-around capture, team upload, purchases in sandbox.
2. Run the migrations on staging and confirm the queries above return rows under real RLS.
3. Create the store products with these prices, and confirm the website PR is merged.

## 8. Secrets and keys (names only)

Supabase function secrets: OPENAI_API_KEY, GEMINI_API_KEY (optional), APPLE_ISSUER_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY, APPLE_BUNDLE_ID, GOOGLE_PLAY_SERVICE_ACCOUNT_JSON, GOOGLE_PLAY_PACKAGE_NAME, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, AGORA_APP_ID, AGORA_APP_CERTIFICATE, RESEND_API_KEY, Expo push access token. (SUPABASE_SERVICE_ROLE_KEY is provided by the platform.)
App (EAS): EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY, EXPO_PUBLIC_GOOGLE_MAPS_API_KEY (native Google Maps key for the arena map; app.config.js writes it to ios.config.googleMapsApiKey, android.config.googleMaps.apiKey and the react-native-maps plugin), EXPO_PUBLIC_BC_GCP_KEY (Google Places API New, used by GooglePlacesInput for address search), EXPO_PUBLIC_AGORA_APP_ID, EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY, EXPO_PUBLIC_IAP_SUBSCRIPTION_SKUS, EXPO_PUBLIC_IAP_CREDIT_PACK_SKUS, Firebase google-services.json and GoogleService-Info.plist.
Website (Vercel): the existing Resend waitlist variables.

## 9. Manual steps

1. Apply migrations 2001, 005 and 2002, deploy the edge functions, and set the secrets.
2. Credit enforcement is ON at launch (owner decision). Switch it on (UPDATE public.analysis_credit_settings SET enforcement_enabled = true) only after sandbox purchases verify, and before the store release.
3. App Store Connect and Play Console: create the shared subscription group (ra_suite_premium_monthly / yearly) and the consumables ra_suite_credits_1 / 5 / 10. Point Apple Server Notifications at iap-apple-webhook and Play RTDN (Pub/Sub) at google-play-rtdn.
4. Meta and TikTok app reviews, if social login or sharing is turned on.
5. Rotate the Android keystore that is in BarrelConnect's git history (commit 3b58f27, May 19, 2026). Don't rewrite history. Breakaway's history has none.
6. Merge the website PR and deploy it on Vercel.

## 10. What Haseeb needs for store submission

- Apple Developer and Play Console access, the bundle ID, and the EAS project (projectId in app.config.js).
- A new Android upload keystore (not BarrelConnect's) stored in EAS credentials.
- The secrets above in EAS and Supabase.
- Listing: name, subtitle, description (Free: 1 AI Quick Check a month; Premium: 3 full analyses a month shared across Rodeoapps.pro apps, walk-around, packs for Premium only), screenshots, and privacy, terms and support URLs (breakawayroping.pro), plus age rating and data-safety answers.
- Review notes: a Premium demo account, a sample breakaway clip, an explanation of the shared Rodeoapps.pro subscription, and where Report and Block are.
