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
