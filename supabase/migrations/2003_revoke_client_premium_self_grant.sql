-- 2003_revoke_client_premium_self_grant.sql   (OPTIONAL, shared-platform security fix; NOT applied)
--
-- Found during the read-only verification of shared project xvqdxghqmgvsygaulzub (2026-12-14).
-- public.sync_android_premium_from_device(boolean, timestamptz) is SECURITY DEFINER, executable by
-- anon + authenticated, and writes profiles.is_premium / premium_expires_at for auth.uid() from
-- CLIENT-SUPPLIED values. protect_profile_entitlement_columns deliberately lets SECURITY DEFINER
-- functions through, so any signed-in user can call it over PostgREST and grant themselves
-- Premium forever (and therefore the suite AI allowance and credit packs).
-- No app code calls it (BarrelConnect migration 122 defines it; no src/ caller). Premium is set
-- server-side by iap-verify-client-purchase / iap-apple-webhook / google-play-rtdn through
-- sync_profile_premium_from_iap, which stays untouched.
--
-- Review with Haseeb / BarrelConnect before applying: confirm no released BarrelConnect build calls it.

begin;
revoke all on function public.sync_android_premium_from_device(boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.sync_android_premium_from_device(boolean, timestamptz) to service_role;
commit;
