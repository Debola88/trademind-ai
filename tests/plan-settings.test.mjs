import assert from "node:assert/strict";
import test from "node:test";
import { applyLimitOverrides, PLAN_LIMITS, validateLimitOverrides } from "../packages/shared/src/tester/entitlements.mjs";
import { GRANTABLE_PERMISSIONS, visibleTabs } from "../packages/shared/src/permissions.mjs";
import { currentPlanLimits, ensurePlanSettings, PlanSettingsError, resetPlanSettingsCache, savePlanSettings } from "../apps/api/src/lib/plan-settings.ts";
import { getEntitlements } from "../apps/api/src/lib/entitlements.ts";

test("limit edits are checked: known keys, whole numbers in range, unlimited only where allowed", () => {
  assert.deepEqual(validateLimitOverrides({ free: { testsPerMonth: 10 } }), { ok: true, value: { free: { testsPerMonth: 10 } } });
  assert.deepEqual(validateLimitOverrides({ pro: { testsPerMonth: null } }), { ok: true, value: { pro: { testsPerMonth: null } } });
  assert.equal(validateLimitOverrides({ free: { savedStrategies: null } }).ok, false);
  assert.equal(validateLimitOverrides({ free: { savedStrategies: 0 } }).ok, false);
  assert.equal(validateLimitOverrides({ free: { historyDays: 99999 } }).ok, false);
  assert.equal(validateLimitOverrides({ free: { testsPerMonth: 2.5 } }).ok, false);
  assert.equal(validateLimitOverrides({ free: { pairs: ["GBP/USD"] } }).ok, false, "markets are not editable");
  assert.equal(validateLimitOverrides({ enterprise: {} }).ok, false);
  assert.equal(validateLimitOverrides(null).ok, false);
});

test("edits apply on top of the defaults; invalid stored edits are ignored", () => {
  const plans = applyLimitOverrides({ free: { testsPerMonth: 10 }, pro: { activeDeployments: 8 } });
  assert.equal(plans.free.testsPerMonth, 10);
  assert.equal(plans.free.savedStrategies, PLAN_LIMITS.free.savedStrategies);
  assert.deepEqual(plans.free.pairs, PLAN_LIMITS.free.pairs);
  assert.equal(plans.pro.activeDeployments, 8);
  assert.equal(applyLimitOverrides({ free: { testsPerMonth: -1 } }).free.testsPerMonth, PLAN_LIMITS.free.testsPerMonth);
});

function fakeDb(stored) {
  const calls = [];
  return {
    calls,
    async query(text, params) {
      calls.push({ text, params });
      if (text.startsWith("SELECT value FROM platform_settings")) return { rows: stored ? [{ value: stored }] : [] };
      if (text.startsWith("SELECT s.value")) return { rows: stored ? [{ value: stored, updated_at: new Date(), email: "owner@x" }] : [] };
      if (text.startsWith("INSERT INTO platform_settings")) return { rows: [], rowCount: 1 };
      throw new Error(`unexpected: ${text}`);
    },
  };
}

test("entitlements use the owner's limits once loaded, and the cache refreshes at most once a minute", async () => {
  resetPlanSettingsCache();
  assert.equal(getEntitlements({ plan: "free" }).limits.testsPerMonth, PLAN_LIMITS.free.testsPerMonth);
  const db = fakeDb({ free: { testsPerMonth: 12 } });
  await ensurePlanSettings(db, 1_000_000);
  assert.equal(getEntitlements({ plan: "free" }).limits.testsPerMonth, 12);
  assert.equal(getEntitlements({ plan: "free" }).planId, "free");
  assert.equal(getEntitlements({ plan: "pro" }).planId, "pro");
  assert.equal(getEntitlements({ plan: "mystery" }).planId, "free");
  await ensurePlanSettings(db, 1_030_000);
  assert.equal(db.calls.length, 1, "no second read inside a minute");
  await ensurePlanSettings(db, 1_070_000);
  assert.equal(db.calls.length, 2);
  resetPlanSettingsCache();
});

test("a failed read keeps the limits already in force", async () => {
  resetPlanSettingsCache();
  await ensurePlanSettings(fakeDb({ free: { testsPerMonth: 7 } }), 1_000_000);
  await ensurePlanSettings({ async query() { throw new Error("db down"); } }, 2_000_000);
  assert.equal(currentPlanLimits().free.testsPerMonth, 7);
  resetPlanSettingsCache();
});

test("saving stores only real changes, applies at once, and refuses bad input", async () => {
  resetPlanSettingsCache();
  const db = fakeDb(null);
  const change = await savePlanSettings({ free: { testsPerMonth: 9, savedStrategies: PLAN_LIMITS.free.savedStrategies } }, "owner-id", db);
  assert.deepEqual(change.after, { free: { testsPerMonth: 9 } });
  const insert = db.calls.find((call) => call.text.startsWith("INSERT"));
  assert.deepEqual(JSON.parse(insert.params[1]), { free: { testsPerMonth: 9 } });
  assert.equal(currentPlanLimits().free.testsPerMonth, 9);
  await assert.rejects(savePlanSettings({ free: { testsPerMonth: 0 } }, "owner-id", fakeDb(null)), PlanSettingsError);
  resetPlanSettingsCache();
});

test("the Settings tab is the owner's alone", () => {
  assert.ok(!GRANTABLE_PERMISSIONS.includes("settings.edit"));
  assert.ok(visibleTabs({ role: "superadmin", permissions: [] }).some((tab) => tab.id === "settings"));
  assert.ok(!visibleTabs({ role: "staff", permissions: [...GRANTABLE_PERMISSIONS] }).some((tab) => tab.id === "settings"));
});

test("plan switches: MetaTrader by login can be turned on or off per plan, and only with true or false", () => {
  assert.deepEqual(validateLimitOverrides({ free: { metatraderLogin: true } }), { ok: true, value: { free: { metatraderLogin: true } } });
  assert.equal(validateLimitOverrides({ pro: { metatraderLogin: "yes" } }).ok, false);
  assert.equal(validateLimitOverrides({ pro: { metatraderLogin: null } }).ok, false);
  assert.equal(validateLimitOverrides({ free: { telegramAlerts: true } }).ok, false, "only listed switches can be changed");
  const table = applyLimitOverrides({ free: { metatraderLogin: true }, pro: { metatraderLogin: false, testsPerMonth: 40 } });
  assert.deepEqual([table.free.metatraderLogin, table.pro.metatraderLogin, table.pro.testsPerMonth], [true, false, 40]);
  assert.equal(PLAN_LIMITS.free.metatraderLogin, false, "the built-in default is unchanged");
});

test("prop firms: every ruleset is usable, ids are unique, and each has two phases with sane limits", async () => {
  const { PROP_RULESETS, normalizeRuleset } = await import("../packages/shared/src/prop/rulesets.mjs");
  const ids = PROP_RULESETS.map((ruleset) => ruleset.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ["fundingpips-2step", "alphacapital-pro-8", "fxify-2phase", "e8-classic", "blueguardian-standard-2step"]) assert.ok(ids.includes(id), id);
  for (const ruleset of PROP_RULESETS) {
    const clean = normalizeRuleset(ruleset);
    assert.ok(clean, ruleset.id);
    for (const phase of ruleset.phases) assert.ok(phase.maxDailyLossPct <= phase.maxLossPct && phase.profitTargetPct > 0, ruleset.id);
  }
});

test("prop firms appear on the connect screen with the platforms CorraTrade can reach", async () => {
  const { BROKER_DIRECTORY, brokerDirectory } = await import("../apps/api/src/lib/brokers/directory.ts");
  for (const id of ["ftmo", "fundednext", "the5ers", "fundingpips", "alphacapital", "fxify", "e8markets", "blueguardian"]) {
    const firm = brokerDirectory().find((broker) => broker.id === id);
    assert.ok(firm, id);
    assert.ok(firm.routes.includes("metaapi"), `${id} connects through MetaTrader`);
    assert.match(firm.note, /Challenge Guard/);
    assert.ok(firm.steps.metaapi.length > 0);
  }
  assert.equal(new Set(BROKER_DIRECTORY.map((broker) => broker.id)).size, BROKER_DIRECTORY.length, "no duplicate ids");
});

test("futures prop firms: 6% target, 4% trailing loss that stops at the start, simulator only", async () => {
  const { PROP_RULESETS } = await import("../packages/shared/src/prop/rulesets.mjs");
  const { playPhase } = await import("../packages/shared/src/prop/simulate.mjs");
  const futures = PROP_RULESETS.filter((ruleset) => ruleset.venue === "futures");
  assert.deepEqual(futures.map((ruleset) => ruleset.id).sort(), ["apex-50k-eod", "lucid-50k", "myfundedfutures-rapid-50k", "topstep-50k-combine", "tradeify-growth-50k"]);
  for (const ruleset of futures) {
    assert.match(ruleset.note, /cannot connect/);
    const [phase] = ruleset.phases;
    assert.deepEqual([phase.profitTargetPct, phase.maxLossPct, phase.maxLossType], [6, 4, "trailing"], ruleset.id);
  }
  assert.match(futures.find((ruleset) => ruleset.id === "topstep-50k-combine").note, /server or VPS/);
  // Trailing: a +3% close lifts the floor from 96% to 99%; two -2% days (to 99%) then fail it.
  const apex = futures.find((ruleset) => ruleset.id === "apex-50k-eod").phases[0];
  const days = [[3], [-2], [-2]];
  assert.equal(playPhase(apex, () => days.shift() ?? [], { riskPct: 1 }).outcome, "maxLoss");
  // Without the gain first, the same 3.5% fall stays inside the 4% limit.
  const flat = [[-2], [-1.5]];
  assert.notEqual(playPhase(apex, () => flat.shift() ?? [], { riskPct: 1 }).outcome, "maxLoss");
});

test("Challenge Guard refuses a futures firm (CorraTrade cannot trade those accounts)", async () => {
  const { changeFlow } = await import("../apps/web/src/lib/server/strategies-flows.ts");
  const pro = { id: "u1", email: "p@x", role: "user", plan: "pro" };
  const result = await changeFlow(pro, "11111111-2222-4333-8444-555555555555", { action: "set_prop_challenge", rulesetId: "topstep-50k-combine" }, { change: async () => { throw new Error("must not be called"); } });
  assert.equal(result.status, 400);
  assert.match(result.body.error, /only be simulated/);
});
