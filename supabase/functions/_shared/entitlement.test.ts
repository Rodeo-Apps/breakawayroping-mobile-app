import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
  CreditCheckUnavailableError,
  decideFeatureAccess,
  decideSpend,
  getAccessContext,
  isMissingObjectError,
  monthlyAllowance,
  noCreditsBody,
  periodEndFor,
  periodStartFor,
  refundCredit,
  spendCredit,
  teamPoolSize,
} from "./entitlement.ts";

const iso = (d: Date) => d.toISOString().slice(0, 10);

Deno.test("period: calendar month when there is no anchor", () => {
  const now = new Date("2026-11-09T12:00:00Z");
  assertEquals(iso(periodStartFor(null, now)), "2026-11-01");
  assertEquals(iso(periodEndFor(null, now)), "2026-12-01");
});

Deno.test("period: anchored on the subscription day", () => {
  assertEquals(iso(periodStartFor(15, new Date("2026-11-09T00:00:00Z"))), "2026-10-15");
  assertEquals(iso(periodEndFor(15, new Date("2026-11-09T00:00:00Z"))), "2026-11-15");
  assertEquals(iso(periodStartFor(15, new Date("2026-11-15T00:00:00Z"))), "2026-11-15");
});

Deno.test("period: day-31 anchor clamps to short months", () => {
  assertEquals(iso(periodStartFor(31, new Date("2027-02-28T10:00:00Z"))), "2027-02-28");
  assertEquals(iso(periodStartFor(31, new Date("2027-02-27T10:00:00Z"))), "2027-01-31");
  assertEquals(iso(periodEndFor(31, new Date("2027-01-31T10:00:00Z"))), "2027-02-28");
});

Deno.test("period: January wraps back to December", () => {
  assertEquals(iso(periodStartFor(20, new Date("2027-01-05T00:00:00Z"))), "2026-12-20");
  assertEquals(iso(periodEndFor(5, new Date("2026-12-10T00:00:00Z"))), "2027-01-05");
});

Deno.test("allowance: premium 3, free 1", () => {
  assertEquals(monthlyAllowance("premium"), 3);
  assertEquals(monthlyAllowance("coach"), 3);
  assertEquals(monthlyAllowance("none"), 1);
});

Deno.test("decideSpend: included allowance first", () => {
  assertEquals(decideSpend({ tier: "premium", includedUsed: 2, packBalance: 5, enforced: true }), {
    allowed: true, pool: "included", mode: "full", overAllowance: false,
  });
});

Deno.test("decideSpend: free tier gets a Quick Check only when enforced", () => {
  const on = decideSpend({ tier: "none", includedUsed: 0, packBalance: 0, enforced: true });
  assert(on.allowed && on.mode === "quick");
  const off = decideSpend({ tier: "none", includedUsed: 0, packBalance: 0, enforced: false });
  assert(off.allowed && off.mode === "full");
});

Deno.test("decideSpend: pack credits after the allowance, always full", () => {
  assertEquals(decideSpend({ tier: "none", includedUsed: 1, packBalance: 1, enforced: true }), {
    allowed: true, pool: "pack", mode: "full", overAllowance: false,
  });
});

Deno.test("decideSpend: out of credits is blocked only when enforced", () => {
  assertEquals(decideSpend({ tier: "premium", includedUsed: 3, packBalance: 0, enforced: true }), {
    allowed: false, reason: "no_credits",
  });
  assertEquals(decideSpend({ tier: "premium", includedUsed: 9, packBalance: 0, enforced: false }), {
    allowed: true, pool: "included", mode: "full", overAllowance: true,
  });
});

Deno.test("teamPoolSize: 40 for Team, 120 for Program, override wins", () => {
  assertEquals(teamPoolSize(10), 40);
  assertEquals(teamPoolSize(null), 40);
  assertEquals(teamPoolSize(30), 120);
  assertEquals(teamPoolSize(30, 55), 55);
  assertEquals(teamPoolSize(10, 0), 0);
});

Deno.test("decideFeatureAccess: baselines need Premium, reports need coach (when enforced)", () => {
  assertEquals(decideFeatureAccess("walkaround_baseline", "none", false).allowed, true);
  assertEquals(decideFeatureAccess("walkaround_baseline", "none", true).allowed, false);
  assertEquals(decideFeatureAccess("walkaround_baseline", "premium", true).allowed, true);
  assertEquals(decideFeatureAccess("walkaround_baseline", "coach", true).allowed, true);
  assertEquals(decideFeatureAccess("team_report", "premium", true).allowed, false);
  assertEquals(decideFeatureAccess("team_report", "coach", true).allowed, true);
});

Deno.test("isMissingObjectError recognises a missing RPC/table", () => {
  assert(isMissingObjectError({ code: "PGRST202", message: "x" }));
  assert(isMissingObjectError({ code: "42P01" }));
  assert(isMissingObjectError({ message: "relation \"x\" does not exist" }));
  assert(!isMissingObjectError({ code: "42501", message: "permission denied" }));
  assert(!isMissingObjectError(null));
});

// deno-lint-ignore no-explicit-any
function mockClient(rpcResult: any, settings: any = { data: { enforcement_enabled: false }, error: null }) {
  const calls: Array<{ fn: string; args: unknown }> = [];
  return {
    calls,
    rpc: (fn: string, args?: Record<string, unknown>) => {
      calls.push({ fn, args });
      return Promise.resolve(typeof rpcResult === "function" ? rpcResult(fn) : rpcResult);
    },
    from: (_t: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve(settings) }) }),
    }),
  };
}

Deno.test("spendCredit: missing migration means not enforced (today's behavior)", async () => {
  const c = mockClient({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
  const r = await spendCredit(c, { userId: "u1", feature: "run", analysisRef: "a1" });
  assertEquals(r.allowed, true);
  assertEquals(r.enforced, false);
  assertEquals(r.ledgerUnavailable, true);
  assertEquals(c.calls[0].args, { p_user_id: "u1", p_feature: "run", p_analysis_ref: "a1", p_team_id: null });
});

Deno.test("spendCredit: other DB errors throw a retryable error", async () => {
  const c = mockClient({ data: null, error: { code: "XX000", message: "boom" } });
  await assertRejects(() => spendCredit(c, { userId: "u1", feature: "run" }), CreditCheckUnavailableError);
});

Deno.test("spendCredit: maps allowed and denied rows", async () => {
  const ok = await spendCredit(
    mockClient({ data: { allowed: true, enforced: true, ledger_id: "L1", pool: "pack", mode: "full" }, error: null }),
    { userId: "u1", feature: "run" },
  );
  assertEquals([ok.allowed, ok.ledgerId, ok.pool, ok.mode], [true, "L1", "pack", "full"]);

  const quick = await spendCredit(
    mockClient({ data: { allowed: true, enforced: true, ledger_id: "L2", pool: "included", mode: "quick" }, error: null }),
    { userId: "u1", feature: "run" },
  );
  assertEquals(quick.mode, "quick");

  const no = await spendCredit(
    mockClient({ data: { allowed: false, enforced: true, reason: "no_credits", total_remaining: 0 }, error: null }),
    { userId: "u1", feature: "run" },
  );
  assertEquals([no.allowed, no.reason, no.ledgerId], [false, "no_credits", null]);
  const body = noCreditsBody(no);
  assertEquals(body.code, "no_credits");
  assertEquals(noCreditsBody(no, true).code, "team_pool_empty");
});

Deno.test("refundCredit: no ledger id is a no-op; errors never throw", async () => {
  const c = mockClient({ data: null, error: null });
  await refundCredit(c, null, "x");
  assertEquals(c.calls.length, 0);
  await refundCredit(c, "L1", "gate_rejected");
  assertEquals(c.calls[0], { fn: "refund_analysis_credit", args: { p_ledger_id: "L1", p_reason: "gate_rejected" } });
  const bad = mockClient(() => { throw new Error("network"); });
  await refundCredit(bad, "L1", "x"); // must not throw
});

Deno.test("getAccessContext: tier + switch; missing settings table = off", async () => {
  const on = await getAccessContext(
    mockClient({ data: { tier: "premium" }, error: null }, { data: { enforcement_enabled: true }, error: null }),
    "u1",
  );
  assertEquals(on, { tier: "premium", enforced: true });
  const missing = await getAccessContext(
    mockClient({ data: { tier: "none" }, error: null }, { data: null, error: { code: "42P01", message: "missing" } }),
    "u1",
  );
  assertEquals(missing, { tier: "none", enforced: false });
});

Deno.test("getAccessContext: enforced but tier unreadable -> retryable error, not a lockout", async () => {
  await assertRejects(
    () =>
      getAccessContext(
        mockClient({ data: null, error: { message: "timeout" } }, { data: { enforcement_enabled: true }, error: null }),
        "u1",
      ),
    CreditCheckUnavailableError,
  );
});
