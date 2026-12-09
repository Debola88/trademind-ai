import assert from "node:assert/strict";
import test from "node:test";
import { normalizeRuleset, propRuleset, PROP_RULESETS } from "../packages/shared/src/prop/rulesets.mjs";
import {
  decodeTradeLog,
  encodeTradeLog,
  playPhase,
  scanRisk,
  simulateChallenge,
  TRADE_LOG_MAX,
  tradingDayIndex,
  tradingDays,
} from "../packages/shared/src/prop/simulate.mjs";

const phase = (overrides = {}) => ({
  name: "Test",
  profitTargetPct: 10,
  maxDailyLossPct: 5,
  maxLossPct: 10,
  maxLossType: "static",
  minTradingDays: 0,
  minProfitableDays: 0,
  maxDays: null,
  bestDayMaxSharePct: null,
  ...overrides,
});
/** Plays the given days in order, then quiet days. */
const daysOf = (days) => {
  let index = 0;
  return () => days[index++] ?? [];
};

test("passes when the target is reached, adding days for the minimum trading days", () => {
  assert.deepEqual(playPhase(phase(), daysOf([[5], [5]]), { riskPct: 1 }), { outcome: "passed", days: 2 });
  // Target on day 2 but 4 trading days are required: 2 tiny-trade days are added.
  assert.deepEqual(playPhase(phase({ minTradingDays: 4 }), daysOf([[5], [5]]), { riskPct: 1 }), { outcome: "passed", days: 4 });
});

test("a daily loss breach mid-day counts even when the day would have ended positive", () => {
  assert.deepEqual(playPhase(phase(), daysOf([[-3, -2.5, 10]]), { riskPct: 1 }), { outcome: "dailyLoss", days: 1 });
  // The same trades at half the risk stay inside the limit.
  assert.equal(playPhase(phase(), daysOf([[-3, -2.5, 10]]), { riskPct: 0.5 }).outcome, "time");
});

test("a static max loss never moves; a trailing one follows the best end-of-day balance up to the start", () => {
  const days = [[8], [-4], [-4], [-2.5]];
  // Trailing: the floor rises to 98 after the +8 day, so falling to 97.5 breaks it.
  assert.deepEqual(playPhase(phase({ profitTargetPct: 20, maxLossType: "trailing" }), daysOf(days), { riskPct: 1 }), { outcome: "maxLoss", days: 4 });
  // Static: the floor stays at 90.
  assert.equal(playPhase(phase({ profitTargetPct: 20 }), daysOf(days), { riskPct: 1 }).outcome, "time");
  // The trailing floor stops at the starting balance.
  // (115 → floor locks at 100, not 105; it breaks only when the balance goes under 100.)
  const lock = [[15], [-4.9], [-4.9], [-4.9], [-4]];
  assert.deepEqual(playPhase(phase({ profitTargetPct: 50, maxLossType: "trailing" }), daysOf(lock.slice(0, 4)), { riskPct: 1 }).outcome, "time");
  assert.deepEqual(playPhase(phase({ profitTargetPct: 50, maxLossType: "trailing" }), daysOf(lock), { riskPct: 1 }), { outcome: "maxLoss", days: 5 });
});

test("the time limit and the profitable-day and consistency rules", () => {
  assert.deepEqual(playPhase(phase({ maxDays: 3 }), daysOf([[1], [1], [1], [9]]), { riskPct: 1 }), { outcome: "time", days: 3 });
  // Target hit on day 1, but three days of at least +0.5% are needed.
  assert.deepEqual(playPhase(phase({ profitTargetPct: 8, minProfitableDays: 3 }), daysOf([[8], [0.5], [0.5]]), { riskPct: 1 }), { outcome: "passed", days: 3 });
  // The best day (+10) may be at most half the total profit: it passes once profit reaches 20.
  assert.deepEqual(playPhase(phase({ bestDayMaxSharePct: 50 }), daysOf([[10], [4], [4], [2]]), { riskPct: 1 }), { outcome: "passed", days: 4 });
});

const MONDAY = Date.UTC(2026, 0, 5);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

test("trades are grouped into the firm's trading days, with quiet weekdays kept and weekends skipped", () => {
  // 23:00 UTC Monday is already Tuesday for a firm whose day starts at 22:00 UTC.
  assert.equal(tradingDayIndex(MONDAY + 23 * HOUR, 22), tradingDayIndex(MONDAY + DAY + 12 * HOUR, 22));
  const days = tradingDays(
    [
      { exitMs: MONDAY + 10 * HOUR, r: 1 },
      { exitMs: MONDAY + 11 * HOUR, r: -1 },
      { exitMs: MONDAY + 7 * DAY + 10 * HOUR, r: 2 }, // the next Monday
    ],
    22,
  );
  assert.deepEqual(days, [[1, -1], [], [], [], [], [2]]);
});

test("the trade log packs closed trades and reads them back", () => {
  const trades = [
    { entryTime: "2026-01-05T08:00:00Z", exitTime: "2026-01-05T12:30:00Z", netR: 1.234, closedInWindow: true },
    { entryTime: "2026-01-06T08:00:00Z", exitTime: "2026-01-06T09:00:00Z", netR: -1.01, closedInWindow: true },
    { entryTime: "2026-01-07T08:00:00Z", exitTime: null, netR: 0.4, closedInWindow: false },
  ];
  const log = encodeTradeLog(trades);
  assert.equal(log.rows.length, 6);
  assert.equal(log.dropped, 0);
  assert.deepEqual(decodeTradeLog(log), [
    { entryMs: Date.parse("2026-01-05T08:00:00Z"), exitMs: Date.parse("2026-01-05T12:30:00Z"), r: 1.23 },
    { entryMs: Date.parse("2026-01-06T08:00:00Z"), exitMs: Date.parse("2026-01-06T09:00:00Z"), r: -1.01 },
  ]);
  assert.equal(encodeTradeLog([]), null);
  assert.deepEqual(decodeTradeLog(null), []);
  assert.deepEqual(decodeTradeLog({ v: 2, base: 0, rows: [] }), []);

  // Only the most recent trades are kept, and the log stays small.
  const many = Array.from({ length: TRADE_LOG_MAX + 50 }, (_, index) => ({
    entryTime: new Date(MONDAY + index * 2 * DAY).toISOString(),
    exitTime: new Date(MONDAY + index * 2 * DAY + 5 * HOUR).toISOString(),
    netR: index % 2 ? -1.02 : 1.48,
    closedInWindow: true,
  }));
  const big = encodeTradeLog(many);
  assert.equal(big.rows.length, TRADE_LOG_MAX * 3);
  assert.equal(big.dropped, 50);
  assert.ok(JSON.stringify(big).length < 45_000, `${JSON.stringify(big).length} bytes`);
});

/** A trade on each weekday from MONDAY, with the given R values. */
const tradesFrom = (rValues) =>
  rValues.map((r, index) => ({ exitMs: MONDAY + Math.floor(index / 5) * 7 * DAY + (index % 5) * DAY + 10 * HOUR, r }));

test("the simulator is repeatable and gives the obvious answers", () => {
  const ruleset = propRuleset("ftmo-2step");
  const winners = tradesFrom(Array(40).fill(1));
  const winning = simulateChallenge({ trades: winners, ruleset, riskPct: 1, attempts: 300 });
  assert.equal(winning.passPct, 100);
  // 10 days to make 10%, then 5 days for 5% (both above the 4-day minimum).
  assert.equal(winning.medianDaysToPass, 15);
  assert.equal(winning.expectedAttempts, 1);

  const losing = simulateChallenge({ trades: tradesFrom(Array(40).fill(-1)), ruleset, riskPct: 1, attempts: 300 });
  assert.equal(losing.passPct, 0);
  assert.equal(losing.failPct.maxLoss, 100);
  assert.equal(losing.expectedAttempts, null);

  const mixed = tradesFrom(Array.from({ length: 200 }, (_, index) => (index % 5 < 2 ? 2 : -1)));
  const first = simulateChallenge({ trades: mixed, ruleset, riskPct: 1, attempts: 500, seed: 7 });
  const again = simulateChallenge({ trades: mixed, ruleset, riskPct: 1, attempts: 500, seed: 7 });
  assert.deepEqual(first, again);
  const sum = first.passPct + first.failPct.dailyLoss + first.failPct.maxLoss + first.failPct.time;
  assert.ok(Math.abs(sum - 100) < 1e-9);
  // Only failed attempts reach phase two failures.
  assert.ok(first.failPctByPhase.length === 2);
  assert.equal(simulateChallenge({ trades: [], ruleset, riskPct: 1 }), null);
});

test("more risk per trade breaks the daily loss limit more often", () => {
  // Bad days of three losses in a row, between good days.
  const trades = [];
  for (let week = 0; week < 30; week += 1) {
    const monday = MONDAY + week * 7 * DAY;
    for (let k = 0; k < 3; k += 1) trades.push({ exitMs: monday + (10 + k) * HOUR, r: -1 });
    for (let d = 1; d < 5; d += 1) trades.push({ exitMs: monday + d * DAY + 10 * HOUR, r: 1.2 });
  }
  const ruleset = propRuleset("ftmo-1step"); // 3% daily limit
  const low = simulateChallenge({ trades, ruleset, riskPct: 0.5, attempts: 400 });
  const high = simulateChallenge({ trades, ruleset, riskPct: 1, attempts: 400 });
  assert.equal(low.failPct.dailyLoss, 0);
  assert.equal(high.failPct.dailyLoss, 100);
  const scan = scanRisk({ trades, ruleset, attempts: 200 });
  assert.equal(scan.rows.length, 8);
  assert.ok(scan.best.riskPct < 1);
});

test("rulesets: presets are complete, and custom rules are cleaned", () => {
  assert.ok(PROP_RULESETS.length >= 4);
  for (const ruleset of PROP_RULESETS) assert.deepEqual(normalizeRuleset(ruleset), ruleset);
  const custom = normalizeRuleset({ name: "  Mine ", phases: [{ profitTargetPct: 999, maxDailyLossPct: "4", maxLossPct: -5, maxLossType: "weird", maxDays: 30 }] });
  assert.equal(custom.name, "Mine");
  assert.equal(custom.phases[0].profitTargetPct, 50);
  assert.equal(custom.phases[0].maxDailyLossPct, 4);
  assert.equal(custom.phases[0].maxLossPct, 1);
  assert.equal(custom.phases[0].maxLossType, "static");
  assert.equal(custom.phases[0].maxDays, 30);
  assert.equal(normalizeRuleset({ phases: [] }), null);
  assert.equal(normalizeRuleset("nope"), null);
});
