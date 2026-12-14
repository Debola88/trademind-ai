import assert from "node:assert/strict";
import test from "node:test";
import { accountCapBlock, parseAccountCaps } from "../packages/shared/src/execution/account-caps.mjs";
import { getCapsFlow, saveCapsFlow } from "../apps/web/src/lib/server/account-caps-flows.ts";

const caps = { maxDailyLossPercent: 3, maxOpenRiskPercent: 2 };

test("no caps, or no balance, blocks nothing", () => {
  assert.equal(accountCapBlock({ caps: null, balance: 1000, lossToday: 999, openRisk: 999, newRisk: 999 }), null);
  assert.equal(accountCapBlock({ caps: { maxDailyLossPercent: null, maxOpenRiskPercent: null }, balance: 1000, lossToday: 999, openRisk: 999, newRisk: 999 }), null);
});

test("the daily loss cap blocks once today's losses reach it, across strategies", () => {
  assert.equal(accountCapBlock({ caps, balance: 1000, lossToday: 29.99, openRisk: 0, newRisk: 5 }), null);
  assert.match(accountCapBlock({ caps, balance: 1000, lossToday: 30, openRisk: 0, newRisk: 5 }), /daily loss cap of 3%/);
});

test("the open-risk cap counts the new trade with what is already at risk", () => {
  assert.equal(accountCapBlock({ caps, balance: 1000, lossToday: 0, openRisk: 10, newRisk: 10 }), null); // exactly 2%
  const reason = accountCapBlock({ caps, balance: 1000, lossToday: 0, openRisk: 10, newRisk: 10.5 });
  assert.match(reason, /over your 2% cap/);
  assert.match(reason, /1\.00% is already at risk/);
});

test("caps are validated: a percentage within range, or empty", () => {
  assert.deepEqual(parseAccountCaps({ maxDailyLossPercent: 3, maxOpenRiskPercent: null }).caps, { maxDailyLossPercent: 3, maxOpenRiskPercent: null, cooldownLosses: null, cooldownHours: null });
  assert.deepEqual(parseAccountCaps({}).caps, { maxDailyLossPercent: null, maxOpenRiskPercent: null, cooldownLosses: null, cooldownHours: null });
  for (const bad of [{ maxDailyLossPercent: 0 }, { maxDailyLossPercent: 80 }, { maxOpenRiskPercent: "5" }, { maxOpenRiskPercent: NaN }]) assert.ok(parseAccountCaps(bad).error, JSON.stringify(bad));
  assert.ok(parseAccountCaps([]).error);
});

test("the flows save only validated caps", async () => {
  const saved = [];
  const deps = { get: async () => caps, save: async (id, c) => saved.push([id, c]) };
  assert.equal((await getCapsFlow({ id: "u" }, deps)).body.caps.maxDailyLossPercent, 3);
  assert.equal((await saveCapsFlow({ id: "u" }, { maxDailyLossPercent: 500 }, deps)).status, 400);
  assert.equal(saved.length, 0);
  assert.equal((await saveCapsFlow({ id: "u" }, { maxDailyLossPercent: 2, maxOpenRiskPercent: 4 }, deps)).status, 200);
  assert.deepEqual(saved[0], ["u", { maxDailyLossPercent: 2, maxOpenRiskPercent: 4, cooldownLosses: null, cooldownHours: null }]);
});

test("the cool-down is validated as a pair of whole numbers", () => {
  assert.deepEqual(parseAccountCaps({ cooldownLosses: 3, cooldownHours: 6 }).caps, { maxDailyLossPercent: null, maxOpenRiskPercent: null, cooldownLosses: 3, cooldownHours: 6 });
  assert.ok(parseAccountCaps({ cooldownLosses: 3 }).error, "needs both");
  assert.ok(parseAccountCaps({ cooldownHours: 6 }).error, "needs both");
  for (const bad of [{ cooldownLosses: 1, cooldownHours: 6 }, { cooldownLosses: 3, cooldownHours: 100 }, { cooldownLosses: 2.5, cooldownHours: 6 }, { cooldownLosses: "3", cooldownHours: 6 }]) assert.ok(parseAccountCaps(bad).error, JSON.stringify(bad));
});

test("cool-down maths: the streak must be reached and the hours not yet passed", () => {
  const caps = { maxDailyLossPercent: null, maxOpenRiskPercent: null, cooldownLosses: 3, cooldownHours: 6 };
  const input = { caps, balance: 1000, lossToday: 0, openRisk: 0, newRisk: 5 };
  assert.equal(accountCapBlock({ ...input, lossStreak: 2, hoursSinceLastTrade: 1 }), null);
  assert.match(accountCapBlock({ ...input, lossStreak: 3, hoursSinceLastTrade: 5.5 }), /about 1 more hour /);
  assert.equal(accountCapBlock({ ...input, lossStreak: 3, hoursSinceLastTrade: 6 }), null);
});
