import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { PRO_PRESET_LISTING, STRATEGY_PRESETS } from "../packages/shared/src/strategy-dsl/presets.mjs";
import { PRO_PRESETS, getProPreset, proPresetFor } from "../packages/shared/src/strategy-dsl/pro-presets.mjs";
import { attachmentFor } from "../apps/api/src/lib/community/store.ts";
import { withProLock } from "../apps/web/src/lib/server/pro-lock.ts";

/** An import (static or dynamic) of the server-only module, as opposed to a mention in a comment. */
const IMPORTS_PRO = /(from\s+|import\()\s*["'][^"']*pro-presets/;
const frequent = getProPreset("daily-pullback-hourly-frequent").definition;

test("the browser's preset module carries no Pro rules; the listing matches the server's presets", () => {
  assert.ok(STRATEGY_PRESETS.every((preset) => preset.plan !== "pro"));
  assert.deepEqual(PRO_PRESET_LISTING.map((preset) => preset.id), PRO_PRESETS.map((preset) => preset.id));
  for (const listing of PRO_PRESET_LISTING) {
    assert.equal("definition" in listing, false, listing.id);
    assert.deepEqual(listing.historicalResult, getProPreset(listing.id).historicalResult);
    assert.doesNotMatch(listing.summary, /RSI is below \d|below 20|below 10|below 35|ATR away/, "no exact thresholds in the public text");
  }
});

test("no component, client module or browser-loaded file imports the server-only Pro rules", () => {
  const offenders = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(tsx?|mjs)$/.test(name) && IMPORTS_PRO.test(readFileSync(full, "utf8"))) offenders.push(full);
    }
  };
  walk("apps/web/src/components");
  walk("apps/web/src/lib/client");
  walk("apps/web/src/lib/tester");
  walk("apps/web/src/lib/builder");
  assert.deepEqual(offenders, []);
  for (const file of ["presets.mjs", "schema.mjs", "describe.mjs"]) {
    assert.doesNotMatch(readFileSync(`packages/shared/src/strategy-dsl/${file}`, "utf8"), IMPORTS_PRO, file);
  }
});

test("community: a shared Pro preset loses its rules for readers without Pro; others keep everything", () => {
  const attachment = { type: "strategy", name: "x", entryTimeframe: "H1", definition: frequent, test: null };
  const free = attachmentFor(attachment, false);
  assert.equal(free.definition, null);
  assert.equal(free.proOnly, true);
  assert.equal(attachmentFor(attachment, true), attachment);
  const own = { ...attachment, definition: { ...frequent, timeStopCandles: 40 } };
  assert.equal(attachmentFor(own, false), own, "a different strategy is untouched");
  assert.equal(attachmentFor({ type: "trade" }, false).type, "trade");
});

test("saved strategies and past tests: locked for Free with the rules withheld, open for Pro", () => {
  const saved = { id: "s1", name: "Mine", definition: { ...frequent, meta: { name: "Renamed" }, risk: { riskPercent: 2 } } };
  const locked = withProLock(saved, "free");
  assert.equal(locked.definition, null);
  assert.match(locked.locked, /part of the Pro plan/);
  assert.equal(withProLock(saved, "pro"), saved);
  assert.ok(proPresetFor(saved.definition));
});

test("starting or resuming a Pro preset passes the plan to the store; the store refuses it without Pro", async () => {
  const { activateFlow, changeFlow } = await import("../apps/web/src/lib/server/strategies-flows.ts");
  const free = { id: "u1", email: "f@x", role: "user", plan: "free" };
  let seen = null;
  const deps = {
    marketAccess: async () => ({ ok: true }),
    activate: async (input) => { seen = input.planId; throw Object.assign(new Error("refused"), { status: 403 }); },
    change: async (_u, _i, _c, limits) => { seen = limits.planId; return {}; },
  };
  await activateFlow(free, { strategyId: "s1", instruments: ["EUR/USD"], mode: "paper" }, deps).catch(() => {});
  assert.equal(seen, "free");
  await changeFlow(free, "11111111-2222-4333-8444-555555555555", { action: "resume" }, deps);
  assert.equal(seen, "free");
});

test("after a downgrade, a running Pro preset is paused with a reason and a notice; Pro and staff keep running", async () => {
  const { pausePlanBlockedDeployments } = await import("../apps/api/src/lib/strategy-runner/plan-check.ts");
  const rows = [
    { id: "d1", user_id: "u1", name: "Freq", definition: frequent, role: "user", plan: "free", permissions: [] },
    { id: "d2", user_id: "u2", name: "Freq", definition: frequent, role: "user", plan: "pro", permissions: [] },
    { id: "d3", user_id: "u3", name: "Freq", definition: frequent, role: "superadmin", plan: "free", permissions: [] },
    { id: "d4", user_id: "u1", name: "Own", definition: { ...frequent, timeStopCandles: 40 }, role: "user", plan: "free", permissions: [] },
  ];
  const updates = [];
  const sent = [];
  const db = {
    async query(sql, params = []) {
      if (sql.includes("FROM strategy_deployments AS d")) return { rows };
      if (sql.startsWith("UPDATE strategy_deployments")) { updates.push(params); return { rowCount: 1, rows: [] }; }
      return { rows: [], rowCount: 1 };
    },
  };
  const result = await pausePlanBlockedDeployments(db, { notify: async (userId, input) => sent.push({ userId, input }) });
  assert.deepEqual(result, { paused: 1 });
  assert.equal(updates[0][0], "d1");
  assert.match(updates[0][1], /no longer on Pro/);
  assert.equal(sent[0].userId, "u1");
});

test("the running-strategy window withholds a Pro preset's rules without Pro, and shows them with Pro", async () => {
  const { deploymentDetailFlow } = await import("../apps/web/src/lib/server/strategies-flows.ts");
  const deps = {
    getDeployment: async () => ({ id: "d1", versionId: "v1", strategyId: "s1", propChallenge: null }),
    events: async () => [], signals: async () => [], deploymentTrades: async () => [], performance: async () => ({}),
    versionDefinition: async () => frequent,
    getStrategy: async () => ({ id: "s1", definition: frequent }),
    forwardTestInputs: async () => null, marketChecks: async () => [],
  };
  const free = await deploymentDetailFlow({ id: "u1", email: "f@x", role: "user", plan: "free" }, "d1", deps);
  assert.equal(free.body.runningRules, null);
  assert.equal(free.body.savedRules, null);
  assert.match(free.body.rulesLocked, /Pro plan/);
  const pro = await deploymentDetailFlow({ id: "u1", email: "p@x", role: "user", plan: "pro" }, "d1", deps);
  assert.equal(pro.body.runningRules, frequent);
  assert.equal(pro.body.rulesLocked, null);
});

test("favoured markets: Pro presets carry per-market results (best first) and what to avoid; the public text names no markets", () => {
  for (const preset of PRO_PRESETS) {
    assert.equal(preset.markets.length, 6, preset.id);
    const r = preset.markets.map((market) => market.avgR);
    assert.deepEqual(r, [...r].sort((a, b) => b - a), "best first");
    assert.match(preset.avoid, /GER40/);
  }
  for (const listing of PRO_PRESET_LISTING) {
    assert.equal("markets" in listing, false);
    assert.doesNotMatch(listing.summary, /US500|NAS100|US30|GER40|UK100|JP225/, listing.id);
  }
});

test("data export: a downgraded account's saved Pro preset comes without its rules; its own strategies keep theirs", async () => {
  const { exportAccountData } = await import("../apps/api/src/lib/account-export.ts");
  const own = { ...frequent, timeStopCandles: 40 };
  const db = (plan) => ({
    async query(sql) {
      if (sql.includes("FROM auth_users WHERE id")) return { rows: [{ id: "u1", email: "f@x" }] };
      if (sql.includes("AS plan")) return { rows: [{ role: "user", plan, permissions: [] }] };
      if (sql.includes("FROM tester_strategies")) return { rows: [{ id: "s1", name: "Pro one", definition: frequent }, { id: "s2", name: "Mine", definition: own }] };
      if (sql.includes("FROM tester_strategy_versions")) return { rows: [{ id: "v1", definition: frequent }] };
      return { rows: [] };
    },
  });
  const free = await exportAccountData("u1", db("free"));
  assert.match(free.strategies[0].definition, /Withheld/);
  assert.deepEqual(free.strategies[1].definition, own);
  assert.match(free.testedVersions[0].definition, /Withheld/);
  const pro = await exportAccountData("u1", db("pro"));
  assert.deepEqual(pro.strategies[0].definition, frequent);
});
