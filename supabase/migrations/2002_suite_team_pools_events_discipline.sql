-- 2002_suite_team_pools_events_discipline.sql
--
-- Shared Supabase project xvqdxghqmgvsygaulzub. Applies AFTER BarrelConnect's
-- migrations (through 126) and 2001. Written as a file only; NOT applied by the PR.
--
-- 1. Coach / team analysis pools stay BarrelConnect's separate pools
--    (Coach Team 40 / month, Coach Program 120 / month; see analysis_app_settings
--    and spend_analysis_credit(..., 'team_run', team_id) in migration 123).
--    A team is a suite-wide object (coaching_teams), so its pool is ALREADY shared by
--    every Rodeo Apps app: spend_analysis_credit counts ledger rows by team_id, not by app.
--    Team analysis does NOT draw from the personal 3-per-month pool.
--    What this file adds is app_key TRACKING on team-pool rows so per-app usage is
--    reportable. The edge functions stamp app_key after each team spend.
-- 2. rodeo_events.discipline so one shared event table can serve every discipline app.
-- 3. A small view for per-app team pool usage.

begin;

-- 1. Team pool rows: track which app spent them -------------------------------
alter table public.analysis_credit_ledger add column if not exists app_key text;

create or replace function public.tag_team_ledger_app_key(p_ledger_id uuid, p_app_key text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.analysis_credit_ledger
     set app_key = p_app_key
   where id = p_ledger_id and pool = 'team' and app_key is null;
$$;
revoke all on function public.tag_team_ledger_app_key(uuid, text) from public, anon, authenticated;
grant execute on function public.tag_team_ledger_app_key(uuid, text) to service_role;

create or replace view public.suite_team_pool_usage as
select l.team_id,
       coalesce(s.app_key, l.app_key, 'unknown') as app_key,
       date_trunc('month', coalesce(s.created_at, l.created_at) at time zone 'UTC') as month_utc,
       count(*) filter (where l.entry_type = 'spend') as spent,
       count(*) filter (where l.entry_type = 'refund') as refunded
  from public.analysis_credit_ledger l
  left join public.analysis_credit_ledger s on s.id = l.refund_of
 where l.pool = 'team'
 group by 1, 2, 3;
revoke all on public.suite_team_pool_usage from public, anon, authenticated;
grant select on public.suite_team_pool_usage to service_role;

-- 2. Shared events: optional discipline tag ------------------------------------
-- NULL = untagged. Every existing row (BarrelConnect jackpots, WPRA listings) is untagged and
-- is NOT shown by Breakaway, which lists only discipline = 'breakaway_roping'. Producers or an
-- admin tag events; nothing is backfilled here on purpose.
alter table public.rodeo_events add column if not exists discipline text;
create index if not exists rodeo_events_discipline_idx on public.rodeo_events (discipline);

commit;
