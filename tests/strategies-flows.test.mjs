import assert from "node:assert/strict";
import test from "node:test";
import { activateFlow, changeFlow, overviewFlow, strategyStatus } from "../apps/web/src/lib/server/strategies-flows.ts";
import { hashDefinition } from "../apps/api/src/lib/tester-store.ts";
import { getPreset } from "../packages/shared/src/strategy-dsl/presets.mjs";

const free = { id: "u1", email: "t@example.com", role: "user", plan: "free" };
const pro = { ...free, plan: "pro" };
const definition = getPreset("official-trend-pullback").definition;
const hash = hashDefinition(definition);

test("status: running beats tested, and tested means the current rules were tested", () => {
  assert.equal(strategyStatus({ currentHash: hash, latestTest: null, deployment: null }), "draft");
  assert.equal(strategyStatus({ currentHash: hash, latestTest: { versionHash: "older" }, deployment: null }), "draft");
  assert.equal(strategyStatus({ currentHash: hash, latestTest: { versionHash: hash }, deployment: null }), "tested");
  assert.equal(strategyStatus({ currentHash: hash, latestTest: null, deployment: { status: "active", mode: "paper" } }), "paper");
  assert.equal(strategyStatus({ currentHash: hash, latestTest: null, deployment: { status: "paused", mode: "signals" } }), "paused");
});

function deps(overrides = {}) {
  const calls = { activate: [], change: [] };
  return {
    calls,
    listStrategies: async () => [{ id: "s1", name: "Mine", definition, createdAt: "", updatedAt: new Date().toISOString() }],
    listDeployments: async () => [],
    latestTests: async () => ({ s1: { runId: "r1", versionHash: "older", createdAt: "", tradeCount: 12, avgR: 0.2, profitFactor: 1.3, gatePassed: false } }),
    performance: async () => ({}),
    activate: async (input) => (calls.activate.push(input), { id: "d1" }),
    change: async (...args) => (calls.change.push(args), { id: "d1" }),
    getDeployment: async () => null,
    events: async () => [],
    signals: async () => [],
    deploymentTrades: async () => [],
    marketAccess: async () => ({ ok: true }),
    versionDefinition: async () => null,
    getStrategy: async () => null,
    ...overrides,
  };
}

test("the overview flags a test of older rules", async () => {
  const result = await overviewFlow(pro, deps());
  const row = result.body.strategies[0];
  assert.equal(row.status, "draft");
  assert.equal(row.testOutdated, true);
  assert.equal(result.body.limits.activeDeployments, 5);
});

test("activating checks the plan's markets, CFD access and passes the plan's running limit", async () => {
  const d = deps();
  assert.equal((await activateFlow(free, { strategyId: "s1", instruments: ["GBP/USD"], mode: "signals" }, d)).status, 403);
  assert.equal((await activateFlow(pro, { strategyId: "s1", instruments: ["EUR/USD"], mode: "live" }, d)).status, 400);

  const blocked = deps({ marketAccess: async () => ({ ok: false, status: 403, code: "CFD_RISK_NOT_ACCEPTED", message: "Accept the warning." }) });
  const refused = await activateFlow(pro, { strategyId: "s1", instruments: ["XAU/USD"], mode: "paper" }, blocked);
  assert.equal(refused.body.code, "CFD_RISK_NOT_ACCEPTED");
  assert.equal(blocked.calls.activate.length, 0);

  const ok = await activateFlow(free, { strategyId: "s1", instruments: ["EUR/USD"], mode: "paper" }, d);
  assert.equal(ok.status, 201);
  assert.equal(d.calls.activate[0].maxActive, 1);
});

test("changes are validated before reaching the store", async () => {
  const d = deps();
  assert.equal((await changeFlow(pro, "d1", { action: "delete" }, d)).status, 400);
  assert.equal((await changeFlow(pro, "d1", { action: "set_instruments", instruments: "EUR/USD" }, d)).status, 400);
  assert.equal(d.calls.change.length, 0);
  await changeFlow(pro, "d1", { action: "pause", reason: "x".repeat(500) }, d);
  assert.equal(d.calls.change[0][2].reason.length, 200);
  await changeFlow(pro, "d1", { action: "publish" }, d);
  assert.deepEqual(d.calls.change[1][2], { action: "publish" });
});

test("broker mode: practice accounts go straight through; live needs Pro, the agreement and the live gate", async () => {
  const CONNECTION = "22222222-2222-2222-2222-222222222222";
  const limits = { approval: "approve_each", maxRiskPercent: 1, maxDailyLossPercent: 3, maxOpenPositions: 2, maxPerMarket: 1, maxLeverage: 10 };
  const body = { strategyId: "s1", instruments: ["EUR/USD"], mode: "broker", brokerConnectionId: CONNECTION, limits };

  const practice = deps({ connectionEnvironment: async () => "practice" });
  const started = await activateFlow(free, body, practice);
  assert.equal(started.status, 201);
  assert.equal(practice.calls.activate[0].brokerConnectionId, CONNECTION);
  assert.equal(practice.calls.activate[0].limits.approval, "approve_each");

  assert.equal((await activateFlow(free, { ...body, brokerConnectionId: "nope" }, practice)).status, 400);
  assert.equal((await activateFlow(free, body, deps({ connectionEnvironment: async () => null }))).status, 409);

  const live = (overrides = {}) => deps({ connectionEnvironment: async () => "live", liveBlock: async () => null, acceptLiveAgreement: async () => {}, ...overrides });
  assert.equal((await activateFlow(free, body, live())).status, 403, "live is Pro only");
  let agreed = false;
  const blocked = await activateFlow(pro, body, live({ liveBlock: async () => (agreed ? null : "Accept the live trading agreement before trading a live account.") }));
  assert.equal(blocked.body.code, "LIVE_BLOCKED");
  const accepted = await activateFlow(pro, { ...body, acceptLiveAgreement: true }, live({
    acceptLiveAgreement: async () => { agreed = true; },
    liveBlock: async () => (agreed ? null : "Accept the live trading agreement before trading a live account."),
  }));
  assert.equal(accepted.status, 201);
});

test("editing limits passes trades-per-market through, and an older client without it gets one per market", async () => {
  const d = deps();
  const limits = { approval: "auto", maxRiskPercent: 1, maxDailyLossPercent: 3, maxOpenPositions: 3, maxPerMarket: 2, maxLeverage: 10 };
  await changeFlow(pro, "d1", { action: "set_limits", limits }, d);
  assert.deepEqual(d.calls.change[0][2], { action: "set_limits", limits });

  const { maxPerMarket: _omitted, ...older } = limits;
  await changeFlow(pro, "d1", { action: "set_limits", limits: older }, d);
  assert.equal(d.calls.change[1][2].limits.maxPerMarket, 1);

  // A value that is not a number is passed on as NaN, which the store's check refuses.
  await changeFlow(pro, "d1", { action: "set_limits", limits: { ...limits, maxPerMarket: "2" } }, d);
  assert.ok(Number.isNaN(d.calls.change[2][2].limits.maxPerMarket));
});

test("moving a running strategy to another account: same checks as starting on it", async () => {
  const OTHER = "33333333-3333-3333-3333-333333333333";
  const limits = { approval: "auto", maxRiskPercent: 1, maxDailyLossPercent: 3, maxOpenPositions: 2, maxPerMarket: 1, maxLeverage: 10 };
  const move = { action: "set_mode", mode: "broker", brokerConnectionId: OTHER, limits };

  const practice = deps({ connectionEnvironment: async () => "practice" });
  assert.equal((await changeFlow(free, "d1", move, practice)).status, 200);
  assert.deepEqual(practice.calls.change[0][2], { action: "set_mode", mode: "broker", brokerConnectionId: OTHER, limits });

  // A broken or someone else's connection is refused before reaching the store.
  const missing = deps({ connectionEnvironment: async () => null });
  assert.equal((await changeFlow(free, "d1", move, missing)).status, 409);
  assert.equal(missing.calls.change.length, 0);

  // Moving onto a live account needs Pro and the live checks.
  const live = deps({ connectionEnvironment: async () => "live", liveBlock: async () => "Turn on two-step sign-in before trading a live account.", acceptLiveAgreement: async () => {} });
  assert.equal((await changeFlow(free, "d1", move, live)).status, 403);
  const blocked = await changeFlow(pro, "d1", move, live);
  assert.equal(blocked.body.code, "LIVE_BLOCKED");
  assert.equal(live.calls.change.length, 0);
});
