-- 2001_suite_ai_credits_and_breakaway.sql
--
-- Rodeoapps.pro consumer platform, shared Supabase project xvqdxghqmgvsygaulzub.
-- Applies ON TOP of BarrelConnect's AI migrations (110-126) already live on the
-- shared project. Written as a file only; NOT applied by this PR.
--
-- What it does:
--   1. video_analyses / fault_categories get a discipline column (breakaway rows seeded).
--   2. Suite-wide premium entitlement: resolve_suite_entitlement() — one entitlement per
--      profile across every rodeo app (wraps/generalises resolve_entitlement()).
--   3. One shared credit ledger per profile, with app_key on every row:
--        * premium: 3 FULL analyses per UTC calendar month, shared across ALL apps
--        * free:    1 Quick Check per UTC calendar month PER APP (analysis_app_settings)
--        * packs:   PREMIUM-ONLY. Spendable only while premium is active; frozen (kept,
--                   not spent, not expired) when premium lapses. [changeable default]
--   4. reserve -> commit / refund RPCs with a per-user advisory lock, so concurrent runs
--      in two apps cannot double-spend; stale reservations release after 5 minutes.
--   5. Suite product ids ra_suite_*; legacy bc_* ids keep working.
--   6. grant_suite_pack_credits(): purchase validation refuses packs for non-premium users.
-- Depends on: 013, 110, 114, 120/121 (resolve_entitlement), 123 (ledger), 124, 125.

BEGIN;

-- 1. Discipline columns --------------------------------------------------------
ALTER TABLE public.video_analyses
  ADD COLUMN IF NOT EXISTS discipline TEXT NOT NULL DEFAULT 'barrel_racing';
CREATE INDEX IF NOT EXISTS idx_video_analyses_user_discipline
  ON public.video_analyses (user_id, discipline, created_at DESC);

ALTER TABLE public.fault_categories
  ADD COLUMN IF NOT EXISTS discipline TEXT NOT NULL DEFAULT 'barrel_racing';
ALTER TABLE public.fault_categories DROP CONSTRAINT IF EXISTS fault_categories_phase_check;
ALTER TABLE public.fault_categories ADD CONSTRAINT fault_categories_phase_check
  CHECK (phase IN ('approach', 'turn', 'rider', 'exit', 'other',
                   'start', 'position', 'delivery', 'catch', 'stop'));

INSERT INTO public.fault_categories
  (code, phase, label, description, is_catch_all, sort_order, discipline)
VALUES
  ('barrier_broken', 'start', 'Broke the barrier', 'Broke the barrier.', false, 100, 'breakaway_roping'),
  ('late_start', 'start', 'Late out of the box', 'Late out of the box.', false, 101, 'breakaway_roping'),
  ('horse_anticipates_box', 'start', 'Horse anticipates or won''t stand in the box', 'Horse anticipates or won''t stand in the box.', false, 102, 'breakaway_roping'),
  ('overran_calf', 'position', 'Overran the calf', 'Overran the calf.', false, 103, 'breakaway_roping'),
  ('too_far_back', 'position', 'Too far back when throwing', 'Too far back when throwing.', false, 104, 'breakaway_roping'),
  ('wrong_side_or_angle', 'position', 'Wrong side or angle on the calf', 'Wrong side or angle on the calf.', false, 105, 'breakaway_roping'),
  ('horse_ducked_off', 'position', 'Horse ducked off', 'Horse ducked off.', false, 106, 'breakaway_roping'),
  ('late_or_slow_swing', 'delivery', 'Late or slow swing', 'Late or slow swing.', false, 107, 'breakaway_roping'),
  ('loop_too_small', 'delivery', 'Loop too small', 'Loop too small.', false, 108, 'breakaway_roping'),
  ('loop_too_big', 'delivery', 'Loop too big', 'Loop too big.', false, 109, 'breakaway_roping'),
  ('flat_or_closed_loop', 'delivery', 'Flat or closed loop', 'Flat or closed loop.', false, 110, 'breakaway_roping'),
  ('reaching_throw', 'delivery', 'Reached / threw too far', 'Reached / threw too far.', false, 111, 'breakaway_roping'),
  ('missed_loop', 'catch', 'Missed loop', 'Missed loop.', false, 112, 'breakaway_roping'),
  ('illegal_catch', 'catch', 'Illegal catch (leg, belly, flank, tail)', 'Illegal catch (leg, belly, flank, tail).', false, 113, 'breakaway_roping'),
  ('string_broken_by_hand', 'catch', 'String broken by hand', 'String broken by hand.', false, 114, 'breakaway_roping'),
  ('rope_did_not_release', 'catch', 'Rope did not break away from the horn', 'Rope did not break away from the horn.', false, 115, 'breakaway_roping'),
  ('rope_dragged_or_early_slack', 'catch', 'Dragged rope / slack too early', 'Dragged rope / slack too early.', false, 116, 'breakaway_roping'),
  ('weak_or_late_stop', 'stop', 'Weak or late stop', 'Weak or late stop.', false, 117, 'breakaway_roping'),
  ('horse_stopped_before_catch', 'stop', 'Horse stopped before the catch', 'Horse stopped before the catch.', false, 118, 'breakaway_roping'),
  ('rider_off_balance', 'rider', 'Rider off balance', 'Rider off balance.', false, 119, 'breakaway_roping'),
  ('rider_stands_or_leans_early', 'rider', 'Rider stands or leans early', 'Rider stands or leans early.', false, 120, 'breakaway_roping')
ON CONFLICT (code) DO NOTHING;

-- 2. Suite entitlement ----------------------------------------------------------
-- One entitlement per profile for the whole suite. Paid = lifetime, active promo /
-- team code, or an active IAP on ANY suite product (ra_suite_* or legacy bc_*).
CREATE OR REPLACE FUNCTION public.resolve_suite_entitlement(p_user_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN public.resolve_entitlement(p_user_id) || jsonb_build_object('scope', 'suite');
END;
$$;
REVOKE ALL ON FUNCTION public.resolve_suite_entitlement(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_suite_entitlement(UUID) TO authenticated, service_role;

-- 3. Per-app settings + ledger columns -----------------------------------------
CREATE TABLE IF NOT EXISTS public.analysis_app_settings (
  app_key TEXT PRIMARY KEY,
  ai_enabled BOOLEAN NOT NULL DEFAULT true,
  free_quick_monthly INT NOT NULL DEFAULT 1 CHECK (free_quick_monthly >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.analysis_app_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Signed-in users read app AI settings" ON public.analysis_app_settings;
CREATE POLICY "Signed-in users read app AI settings"
  ON public.analysis_app_settings FOR SELECT TO authenticated USING (true);
INSERT INTO public.analysis_app_settings (app_key) VALUES ('barrel_racing'), ('breakaway_roping')
ON CONFLICT (app_key) DO NOTHING;

ALTER TABLE public.analysis_credit_ledger
  ADD COLUMN IF NOT EXISTS app_key TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'committed'
    CHECK (status IN ('reserved', 'committed')),
  ADD COLUMN IF NOT EXISTS reserved_until TIMESTAMPTZ;
-- Existing BarrelConnect rows: tag them for reporting (no copy, no rewrite of history).
UPDATE public.analysis_credit_ledger SET app_key = 'barrel_racing' WHERE app_key IS NULL;
CREATE INDEX IF NOT EXISTS idx_credit_ledger_user_app_created
  ON public.analysis_credit_ledger (user_id, app_key, created_at DESC);

-- Suite settings row: premium shared allowance 3/month. Enforcement ON at launch.
UPDATE public.analysis_credit_settings SET premium_monthly_allowance = 3, updated_at = now() WHERE id;
-- NOTE: on the shared project enforcement_enabled is ALREADY true (BarrelConnect migration 123,
-- verified live 2026-12-14); this file does not touch it. BarrelConnect still spends through
-- spend_analysis_credit, which counts these reserve rows (pool 'included') but ignores
-- status/app_key. See LAUNCH_CHECKLIST.md "Applying the suite migrations".

-- 5. Suite product ids ---------------------------------------------------------
INSERT INTO public.analysis_credit_products (product_id, credits, price_usd) VALUES
  ('ra_suite_credits_1', 1, 0.99),
  ('ra_suite_credits_5', 5, 3.99),
  ('ra_suite_credits_10', 10, 6.99)
ON CONFLICT (product_id) DO NOTHING;

-- UTC calendar month window.
CREATE OR REPLACE FUNCTION public.suite_period_start(p_now TIMESTAMPTZ DEFAULT now())
RETURNS TIMESTAMPTZ LANGUAGE sql IMMUTABLE AS $$
  SELECT (date_trunc('month', p_now AT TIME ZONE 'UTC')) AT TIME ZONE 'UTC';
$$;

-- A ledger spend row that still counts as used (not refunded, not a stale reservation).
CREATE OR REPLACE FUNCTION public._ledger_spend_counts(l public.analysis_credit_ledger)
RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
  SELECT l.entry_type = 'spend'
     AND NOT (l.status = 'reserved' AND l.reserved_until IS NOT NULL AND l.reserved_until < now())
     AND NOT EXISTS (SELECT 1 FROM public.analysis_credit_ledger r WHERE r.refund_of = l.id);
$$;

CREATE OR REPLACE FUNCTION public.get_suite_credit_summary(p_user_id UUID, p_app_key TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  s public.analysis_credit_settings%ROWTYPE;
  v_tier TEXT;
  v_paid BOOLEAN;
  v_start TIMESTAMPTZ := public.suite_period_start(now());
  v_end TIMESTAMPTZ := public.suite_period_start(now()) + interval '1 month';
  v_full_used INT;
  v_quick_used INT;
  v_free_quick INT;
  v_pack INT;
BEGIN
  SELECT * INTO s FROM public.analysis_credit_settings WHERE id;
  v_tier := COALESCE(public.resolve_suite_entitlement(p_user_id) ->> 'tier', 'none');
  v_paid := v_tier IN ('premium', 'coach');
  SELECT COALESCE(free_quick_monthly, 1) INTO v_free_quick FROM public.analysis_app_settings WHERE app_key = p_app_key;
  v_free_quick := COALESCE(v_free_quick, 1);

  -- Premium shared allowance: FULL included spends across every app this UTC month.
  SELECT COUNT(*)::int INTO v_full_used FROM public.analysis_credit_ledger l
   WHERE l.user_id = p_user_id AND l.pool = 'included' AND l.analysis_mode = 'full'
     AND l.created_at >= v_start AND l.created_at < v_end AND public._ledger_spend_counts(l);
  -- Free Quick Check: per app this UTC month.
  SELECT COUNT(*)::int INTO v_quick_used FROM public.analysis_credit_ledger l
   WHERE l.user_id = p_user_id AND l.pool = 'included' AND l.analysis_mode = 'quick'
     AND l.app_key = p_app_key
     AND l.created_at >= v_start AND l.created_at < v_end AND public._ledger_spend_counts(l);
  -- Pack balance (grants - counted spends + refunds). Frozen, not lost, when not premium.
  SELECT COALESCE(SUM(l.delta), 0)::int INTO v_pack FROM public.analysis_credit_ledger l
   WHERE l.user_id = p_user_id AND l.pool = 'pack'
     AND NOT (l.entry_type = 'spend' AND l.status = 'reserved' AND l.reserved_until < now());

  RETURN jsonb_build_object(
    'tier', v_tier,
    'enforced', COALESCE(s.enforcement_enabled, false),
    'app_key', p_app_key,
    'premium_allowance', COALESCE(s.premium_monthly_allowance, 3),
    'premium_full_used', v_full_used,
    'premium_full_remaining', CASE WHEN v_paid THEN GREATEST(COALESCE(s.premium_monthly_allowance, 3) - v_full_used, 0) ELSE 0 END,
    'free_quick_allowance', v_free_quick,
    'free_quick_used', v_quick_used,
    'free_quick_remaining', CASE WHEN v_paid THEN 0 ELSE GREATEST(v_free_quick - v_quick_used, 0) END,
    'pack_balance', GREATEST(v_pack, 0),
    'pack_frozen', (NOT v_paid AND v_pack > 0),
    'period_start', v_start,
    'period_end', v_end
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_suite_credit_summary(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_suite_credit_summary(UUID, TEXT) TO service_role;

-- Client read of its own summary.
CREATE OR REPLACE FUNCTION public.get_my_suite_credits(p_app_key TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL
              ELSE public.get_suite_credit_summary(auth.uid(), p_app_key) END;
$$;
REVOKE ALL ON FUNCTION public.get_my_suite_credits(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_suite_credits(TEXT) TO authenticated;

-- 4. Reserve / commit -----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reserve_analysis_credit(
  p_user_id UUID,
  p_app_key TEXT,
  p_analysis_ref TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v JSONB;
  v_enforced BOOLEAN;
  v_paid BOOLEAN;
  v_pool TEXT;
  v_mode TEXT;
  v_over BOOLEAN := false;
  v_id UUID;
BEGIN
  IF p_user_id IS NULL OR p_app_key IS NULL THEN
    RAISE EXCEPTION 'p_user_id and p_app_key are required';
  END IF;
  -- One lock per USER (not per app): concurrent runs in two apps are serialised.
  PERFORM pg_advisory_xact_lock(hashtextextended('analysis_credits:user:' || p_user_id::text, 0));
  v := public.get_suite_credit_summary(p_user_id, p_app_key);
  v_enforced := (v ->> 'enforced')::boolean;
  v_paid := (v ->> 'tier') IN ('premium', 'coach');

  IF v_paid AND (v ->> 'premium_full_remaining')::int > 0 THEN
    v_pool := 'included'; v_mode := 'full';
  ELSIF v_paid AND (v ->> 'pack_balance')::int > 0 THEN
    v_pool := 'pack'; v_mode := 'full';           -- packs only while premium is active
  ELSIF NOT v_paid AND (v ->> 'free_quick_remaining')::int > 0 THEN
    v_pool := 'included';
    v_mode := CASE WHEN v_enforced THEN 'quick' ELSE 'full' END;
  ELSIF NOT v_enforced THEN
    v_pool := 'included'; v_mode := 'full'; v_over := true;
  ELSE
    RETURN v || jsonb_build_object('allowed', false, 'reason', 'no_credits', 'ledger_id', NULL);
  END IF;

  INSERT INTO public.analysis_credit_ledger
    (user_id, pool, entry_type, delta, feature, analysis_mode, analysis_ref, over_allowance,
     app_key, status, reserved_until)
  VALUES
    (p_user_id, v_pool, 'spend', -1, 'run', v_mode, p_analysis_ref, v_over,
     p_app_key, 'reserved', now() + interval '5 minutes')
  RETURNING id INTO v_id;

  RETURN public.get_suite_credit_summary(p_user_id, p_app_key) || jsonb_build_object(
    'allowed', true, 'ledger_id', v_id, 'pool', v_pool, 'mode', v_mode, 'over_allowance', v_over
  );
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_analysis_credit(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reserve_analysis_credit(UUID, TEXT, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.commit_analysis_credit(p_ledger_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.analysis_credit_ledger
     SET status = 'committed', reserved_until = NULL
   WHERE id = p_ledger_id AND entry_type = 'spend' AND status = 'reserved';
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.commit_analysis_credit(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.commit_analysis_credit(UUID) TO service_role;
-- refund_analysis_credit (123) is reused unchanged: idempotent, one refund per spend.

-- 6. Premium-only pack purchases ------------------------------------------------
CREATE OR REPLACE FUNCTION public.grant_suite_pack_credits(
  p_user_id UUID,
  p_product_id TEXT,
  p_source_reference TEXT,
  p_app_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tier TEXT;
  v_credits INT;
BEGIN
  v_tier := COALESCE(public.resolve_suite_entitlement(p_user_id) ->> 'tier', 'none');
  IF v_tier NOT IN ('premium', 'coach') THEN
    RETURN jsonb_build_object('granted', false, 'reason', 'premium_required');
  END IF;
  SELECT credits INTO v_credits FROM public.analysis_credit_products
   WHERE product_id = p_product_id AND is_active;
  IF v_credits IS NULL THEN
    RETURN jsonb_build_object('granted', false, 'reason', 'unknown_product');
  END IF;
  INSERT INTO public.analysis_credit_ledger
    (user_id, pool, entry_type, delta, feature, product_id, source_reference, app_key, status)
  VALUES
    (p_user_id, 'pack', 'grant', v_credits, 'run', p_product_id, p_source_reference, p_app_key, 'committed')
  ON CONFLICT DO NOTHING;
  RETURN jsonb_build_object('granted', FOUND, 'credits', v_credits);
END;
$$;
REVOKE ALL ON FUNCTION public.grant_suite_pack_credits(UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.grant_suite_pack_credits(UUID, TEXT, TEXT, TEXT) TO service_role;

COMMIT;
