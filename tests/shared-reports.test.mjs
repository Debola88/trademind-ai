import assert from "node:assert/strict";
import test from "node:test";
import { buildSnapshot, shareReportFlow, revokeShareFlow, COSTS_NOTE } from "../apps/web/src/lib/server/shared-report-flows.ts";
import { STRATEGY_PRESETS } from "../packages/shared/src/strategy-dsl/presets.mjs";

const validPresetDefinition = () => structuredClone(STRATEGY_PRESETS[0].definition);

const RUN = "11111111-1111-4111-8111-111111111111";
const user = { id: "u1", plan: "pro", role: "user", permissions: [] };
const report = {
  tradeCount: 40,
  pooled: { trades: 40, winRatePct: 55, avgR: 0.21, ciLowR: 0.02, ciHighR: 0.4, stdR: 1, profitFactor: 1.4 },
  gate: { passed: true, checks: [{ label: "Enough trades", passed: true, actual: "40" }] },
};
const results = [{ outOfSampleTrades: [{ entryTime: "2026-01-02T00:00:00Z", netR: 1 }, { entryTime: "2026-01-03T00:00:00Z", netR: -0.5 }] }];

function deps(overrides = {}) {
  const created = [];
  return {
    created,
    findRun: async () => ({ run_id: RUN, pairs: ["EUR/USD"], settings: { testDays: 90 }, definition: validPresetDefinition() }),
    runTest: async () => ({ report, results }),
    create: async (_u, input) => { created.push(input); return { id: "s1", token: "tok" }; },
    list: async () => [],
    revoke: async () => true,
    now: () => new Date("2026-12-14T10:00:00Z"),
    ...overrides,
  };
}

test("the snapshot holds only the server's numbers and never the rules", () => {
  const snap = buildSnapshot(report, results, "2026-12-14T10:00:00.000Z");
  assert.equal(snap.summary.avgR, 0.21);
  assert.equal(snap.summary.trades, 40);
  assert.deepEqual(snap.curve.map((p) => p.total), [1, 0.5]);
  assert.equal(snap.costsNote, COSTS_NOTE);
  assert.equal(JSON.stringify(snap).includes("definition"), false);
});

test("sharing re-runs the test on the server and stores that result, not anything from the request", async () => {
  const d = deps();
  const out = await shareReportFlow(user, { runId: RUN, report: { pooled: { avgR: 9 } } }, d);
  assert.equal(out.status, 200);
  assert.equal(out.body.share.path, "/r/tok");
  assert.equal(d.created[0].snapshot.summary.avgR, 0.21);
});

test("a bad id, an unknown run, a failed re-run and the limit are all refused plainly", async () => {
  assert.equal((await shareReportFlow(user, { runId: "nope" }, deps())).status, 400);
  assert.equal((await shareReportFlow(user, { runId: RUN }, deps({ findRun: async () => null }))).status, 404);
  assert.equal((await shareReportFlow(user, { runId: RUN }, deps({ runTest: async () => { throw new Error("boom"); } }))).status, 503);
  const { ShareLimitError } = await import("../apps/api/src/lib/shared-reports.ts");
  assert.equal((await shareReportFlow(user, { runId: RUN }, deps({ create: async () => { throw new ShareLimitError("too many"); } }))).status, 429);
});

test("switching a link off needs a valid id and an owned report", async () => {
  assert.equal((await revokeShareFlow(user, "x", deps())).status, 400);
  assert.equal((await revokeShareFlow(user, RUN, deps({ revoke: async () => false }))).status, 404);
  assert.equal((await revokeShareFlow(user, RUN, deps())).status, 200);
});

test("sharing is limited per person: one check at a time, and a few an hour even when they fail", async () => {
  const slow = deps({ runTest: () => new Promise((resolve) => setTimeout(() => resolve({ report, results }), 50)) });
  const other = { ...user, id: "u-limit" };
  const first = shareReportFlow(other, { runId: RUN }, slow);
  assert.equal((await shareReportFlow(other, { runId: RUN }, slow)).status, 429);
  assert.equal((await first).status, 200);
  const failing = deps({ runTest: async () => { throw new Error("boom"); } });
  const busy = { ...user, id: "u-limit-2" };
  let last;
  for (let i = 0; i < 13; i += 1) last = await shareReportFlow(busy, { runId: RUN }, failing);
  assert.equal(last.status, 429);
  assert.match(last.body.error, /this hour/);
});
