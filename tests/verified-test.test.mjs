import assert from "node:assert/strict";
import test from "node:test";
import { summarize, verifiedTestFor } from "../apps/web/src/lib/server/verified-test.ts";

const user = { id: "u1", email: "a@x", role: "user", plan: "pro" };
const row = { run_id: "r1", pairs: ["EUR/USD"], settings: { testDays: 60 }, definition: {}, server_check: null };
const serverReport = { tradeCount: 120, pooled: { avgR: 0.08, profitFactor: 1.3 }, gate: { passed: false } };
const deps = (over = {}) => {
  const saved = [];
  return {
    saved,
    deps: {
      latestRun: async () => row,
      runTest: async () => serverReport,
      save: async (userId, runId, check) => saved.push({ userId, runId, check }),
      now: () => new Date("2026-12-13T12:00:00Z"),
      ...over,
    },
  };
};

test("a shared strategy shows the server's own numbers, never the browser's report, and keeps them", async () => {
  const { deps: d, saved } = deps();
  const result = await verifiedTestFor(user, "s1", d);
  assert.deepEqual(result.test, {
    tradeCount: 120, trades: null, winRatePct: null, avgR: 0.08, ciLowR: null, ciHighR: null, stdR: null, profitFactor: 1.3, gatePassed: false,
    testedAt: "2026-12-13T12:00:00.000Z", verified: true,
  });
  assert.equal(saved.length, 1);
  assert.equal(saved[0].runId, "r1");
});

test("a test already checked is not run again", async () => {
  const kept = summarize(serverReport, "2026-12-01T00:00:00Z");
  let ran = false;
  const { deps: d } = deps({ latestRun: async () => ({ ...row, server_check: kept }), runTest: async () => { ran = true; } });
  assert.deepEqual((await verifiedTestFor(user, "s1", d)).test, kept);
  assert.equal(ran, false);
});

test("no test of the current rules, or a re-run that fails or runs out of time, shows no numbers", async () => {
  assert.deepEqual(await verifiedTestFor(user, "s1", deps({ latestRun: async () => null }).deps), { test: null, reason: "untested" });
  const original = console.error;
  console.error = () => {};
  try {
    const failing = deps({ runTest: async () => { throw new Error("timeout"); } });
    assert.deepEqual(await verifiedTestFor(user, "s1", failing.deps), { test: null, reason: "unchecked" });
    assert.equal(failing.saved.length, 0);
  } finally {
    console.error = original;
  }
});

test("a server check planted in a cached value without the verified mark is ignored", async () => {
  const { deps: d, saved } = deps({ latestRun: async () => ({ ...row, server_check: { tradeCount: 999, avgR: 5 } }) });
  assert.equal((await verifiedTestFor(user, "s1", d)).test.tradeCount, 120);
  assert.equal(saved.length, 1);
});

import { verifyRun } from "../apps/web/src/lib/server/verified-test.ts";
import { verifyStrategiesBatchFlow, verifyStrategyFlow } from "../apps/web/src/lib/server/admin-flows.ts";

test("admin: any finished test can be verified with its author's plan; an unknown test is refused", async () => {
  let usedPlan = null;
  const saved = [];
  const result = await verifyRun("r9", {
    find: async () => ({ ...row, run_id: "r9", user_id: "author", role: "user", plan: "free", permissions: [] }),
    runTest: async (author) => { usedPlan = author.plan; return { ...serverReport, pooled: { ...serverReport.pooled, trades: 118, winRatePct: 61, ciLowR: -0.02, ciHighR: 0.18 } }; },
    save: async (userId, runId, check) => saved.push({ userId, runId, check }),
    now: () => new Date("2026-12-13T12:00:00Z"),
  });
  assert.equal(usedPlan, "free", "the author's history limits, not the admin's");
  assert.deepEqual([result.test.trades, result.test.winRatePct, result.test.ciLowR, result.test.ciHighR], [118, 61, -0.02, 0.18]);
  assert.deepEqual(saved.map((item) => [item.userId, item.runId]), [["author", "r9"]]);
  assert.deepEqual(await verifyRun("nope", { find: async () => null, runTest: async () => ({}), save: async () => {}, now: () => new Date() }), { test: null, reason: "missing" });
});

test("admin verify flows: one strategy, a time-boxed batch, and plain errors", async () => {
  const UUID = "11111111-2222-4333-8444-555555555555";
  const verified = { test: summarize(serverReport, "2026-12-13T12:00:00Z") };
  const one = await verifyStrategyFlow(UUID, { detail: async () => ({ strategy: { test: { runId: "r1" } } }), verify: async () => verified });
  assert.equal(one.status, 200);
  assert.equal(one.audit.action, "strategy.verify");
  assert.equal((await verifyStrategyFlow(UUID, { detail: async () => ({ strategy: { test: null } }), verify: async () => verified })).status, 409);
  assert.equal((await verifyStrategyFlow(UUID, { detail: async () => ({ strategy: { test: { runId: "r1" } } }), verify: async () => ({ test: null, reason: "unchecked" }) })).status, 503);
  assert.equal((await verifyStrategyFlow("not-a-uuid", { detail: async () => null, verify: async () => verified })).status, 404);

  let clock = 0;
  const calls = [];
  const batch = await verifyStrategiesBatchFlow({
    pending: async () => ({ runs: [1, 2, 3, 4, 5].map((n) => ({ id: `s${n}`, run_id: `r${n}` })), remaining: 9 }),
    verify: async (runId) => { calls.push(runId); clock += 6_000; return runId === "r2" ? { test: null, reason: "unchecked" } : verified; },
    now: () => clock,
  });
  assert.deepEqual(calls, ["r1", "r2", "r3"], "stops starting new tests after the time budget");
  assert.deepEqual(batch.body, { verified: 2, failed: 1, remaining: 7 });
});

test("a check saved before the spread was recorded is run once more; a run with no time left is not started", async () => {
  const old = { tradeCount: 120, avgR: 0.08, profitFactor: 1.3, gatePassed: false, testedAt: "2026-12-13T09:00:00Z", verified: true };
  const refreshed = deps({ latestRun: async () => ({ ...row, server_check: old }), runTest: async () => ({ ...serverReport, pooled: { ...serverReport.pooled, stdR: 1.1 } }) });
  assert.equal((await verifiedTestFor(user, "s1", refreshed.deps)).test.stdR, 1.1);
  assert.equal(refreshed.saved.length, 1);

  let ran = false;
  const author = { ...row, user_id: "author", role: "user", plan: "comp", permissions: [] };
  const none = await verifyRun("r1", { find: async () => author, runTest: async () => { ran = true; }, save: async () => {}, now: () => new Date() }, { timeLimitMs: 0 });
  assert.deepEqual([none, ran], [{ test: null, reason: "unchecked" }, false]);
  let planUsed = null;
  await verifyRun("r1", { find: async () => author, runTest: async (a) => { planUsed = a.plan; return serverReport; }, save: async () => {}, now: () => new Date() });
  assert.equal(planUsed, "free", "an unknown stored plan is treated as Free, like everywhere else");
});
