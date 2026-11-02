import assert from "node:assert/strict";
import test from "node:test";
import { backtestDefinition } from "../packages/shared/src/backtest/engine.mjs";

const HOUR = 60 * 60 * 1000;
const START = Date.UTC(2026, 0, 5);

function bar(index, open, high, low, close) {
  return { time: new Date(START + index * HOUR).toISOString(), open, high, low, close };
}

// 20 quiet candles (so ATR is ready), then a close that crosses above 1.1000.
function warmup() {
  return Array.from({ length: 20 }, (_, index) => bar(index, 1.099, 1.0995, 1.0985, 1.099));
}

function definition(overrides = {}) {
  return {
    meta: { name: "Cross 1.1" },
    entryTimeframe: "H1",
    series: { close: { type: "price", field: "close" } },
    entry: { long: { op: "crossesAbove", left: "close", right: 1.1 } },
    stop: { type: "pips", pips: 10 },
    target: { type: "rr", r: 2 },
    ...overrides,
  };
}

function run(candles, overrides = {}, options = {}) {
  return backtestDefinition(definition(overrides), {
    symbol: "EUR/USD",
    entryCandles: candles,
    ...options,
  });
}

// Signal candle 20 closes at 1.1005: stop 1.0995, target 1.1025.
const signalCandle = () => bar(20, 1.099, 1.1008, 1.0988, 1.1005);

test("a winning long fills at the next open and exits at the target for exactly +2R", () => {
  const result = run([
    ...warmup(),
    signalCandle(),
    bar(21, 1.1005, 1.101, 1.1, 1.1008),
    bar(22, 1.1008, 1.103, 1.1006, 1.1028),
    bar(23, 1.1028, 1.1035, 1.1025, 1.103),
  ]);
  assert.equal(result.totalTrades, 1);
  const trade = result.trades[0];
  assert.equal(trade.direction, "BUY");
  assert.equal(trade.entry, 1.1005);
  assert.equal(trade.exitReason, "Target");
  assert.ok(Math.abs(trade.exit - 1.1025) < 1e-12);
  assert.ok(Math.abs(trade.netR - 2) < 1e-9);
  assert.equal(result.winRatePct, 100);
  assert.ok(Math.abs(result.avgR - 2) < 1e-9);
  assert.ok(result.totalReturnPct > 1.9 && result.totalReturnPct < 2.1);
});

test("a stop is hit at the stop level for exactly -1R", () => {
  const result = run([
    ...warmup(),
    signalCandle(),
    bar(21, 1.1005, 1.101, 1.1, 1.1008),
    bar(22, 1.1008, 1.1009, 1.0993, 1.0996),
  ]);
  const trade = result.trades[0];
  assert.equal(trade.exitReason, "Stop");
  assert.ok(Math.abs(trade.netR + 1) < 1e-9);
  assert.equal(result.winRatePct, 0);
});

test("a gap through the stop fills at the open and loses more than 1R", () => {
  const result = run([
    ...warmup(),
    signalCandle(),
    bar(21, 1.1005, 1.101, 1.1, 1.1008),
    bar(22, 1.098, 1.0985, 1.0975, 1.098),
  ]);
  const trade = result.trades[0];
  assert.equal(trade.exitReason, "Stop");
  assert.equal(trade.exit, 1.098);
  assert.ok(Math.abs(trade.netR - (1.098 - 1.1005) / 0.001) < 1e-9);
});

test("when stop and target are both touched in one candle, the stop wins", () => {
  const sameEntryCandle = run([
    ...warmup(),
    signalCandle(),
    bar(21, 1.1005, 1.103, 1.0985, 1.1),
  ]);
  assert.equal(sameEntryCandle.trades[0].exitReason, "Stop");
  assert.ok(Math.abs(sameEntryCandle.trades[0].netR + 1) < 1e-9);

  const laterCandle = run([
    ...warmup(),
    signalCandle(),
    bar(21, 1.1005, 1.101, 1.1, 1.1008),
    bar(22, 1.1008, 1.1035, 1.0985, 1.1),
  ]);
  assert.equal(laterCandle.trades[0].exitReason, "Stop");
});

test("spread, slippage and commission reduce the result", () => {
  const candles = [
    ...warmup(),
    signalCandle(),
    bar(21, 1.1005, 1.101, 1.1, 1.1008),
    bar(22, 1.1008, 1.103, 1.1006, 1.1028),
  ];
  const free = run(candles).trades[0].netR;
  const costly = run(candles, {}, { spreadPips: 0.4, slippagePips: 0.2, commissionPerLotPerSideUsd: 3.5 });
  assert.ok(costly.trades[0].netR < free);
  assert.ok(costly.commissionPaidUsd > 0);
  assert.throws(() => run(candles, {}, { spreadPips: -1 }), /non-negative/);
});

test("a rule exit closes the trade at the candle close", () => {
  const result = run(
    [
      ...warmup(),
      signalCandle(),
      bar(21, 1.1005, 1.101, 1.1, 1.1008),
      bar(22, 1.1008, 1.1012, 1.1002, 1.1003),
      bar(23, 1.1003, 1.1008, 1.0998, 1.0999),
    ],
    { exits: { long: [{ op: "crossesBelow", left: "close", right: 1.1 }] } },
  );
  const trade = result.trades[0];
  assert.equal(trade.exitReason, "Rule exit");
  assert.equal(trade.exit, 1.0999);
  assert.equal(trade.exitTime, bar(23).time);
});

test("a time stop closes the trade after the set number of candles", () => {
  const quiet = (index) => bar(index, 1.1006, 1.1011, 1.1001, 1.1006);
  const result = run(
    [...warmup(), signalCandle(), quiet(21), quiet(22), quiet(23), quiet(24), quiet(25)],
    { timeStopCandles: 3 },
  );
  const trade = result.trades[0];
  assert.equal(trade.exitReason, "Time stop");
  // Entry candle 21 counts as candle 1, so the third candle is index 23.
  assert.equal(trade.exitTime, quiet(23).time);
});

test("a trade still open when the data ends is marked to the last close", () => {
  const result = run([
    ...warmup(),
    signalCandle(),
    bar(21, 1.1005, 1.1015, 1.1, 1.101),
    bar(22, 1.101, 1.1015, 1.1005, 1.1012),
  ]);
  const trade = result.trades[0];
  assert.equal(trade.result, "Open");
  assert.equal(result.closedTrades, 0);
  assert.ok(Math.abs(trade.netR - (1.1012 - 1.1005) / 0.001) < 1e-9);
  assert.ok(result.endingEquity > result.endingBalance);
});

test("only one trade is open at a time", () => {
  const candles = [
    ...warmup(),
    signalCandle(),
    bar(21, 1.1005, 1.1012, 1.1, 1.1008),
    bar(22, 1.1008, 1.1012, 1.0998, 1.0999),
    bar(23, 1.0999, 1.1012, 1.0996, 1.1006),
    bar(24, 1.1006, 1.101, 1.1002, 1.1005),
  ];
  const result = run(candles, {
    entry: { long: { op: ">", left: "close", right: 1.0 } },
    target: { type: "none" },
    timeStopCandles: 2,
  });
  // Every candle would signal, but trades cannot overlap.
  for (let index = 1; index < result.trades.length; index += 1) {
    assert.ok(Date.parse(result.trades[index].entryTime) > Date.parse(result.trades[index - 1].exitTime) - 1);
  }
  assert.ok(result.trades.length >= 2);
});

test("the daily loss limit blocks further entries that day", () => {
  // Shift time so candle 20 is 00:00 UTC and the next 16 candles stay on one day.
  const onOneDay = (candles) =>
    candles.map((candle, index) => ({
      ...candle,
      time: new Date(START - 20 * HOUR + index * HOUR).toISOString(),
    }));
  const losers = [];
  for (let index = 0; index < 8; index += 1) {
    losers.push(bar(21 + index * 2, 1.1005, 1.1008, 1.1002, 1.1006));
    // Drops through the stop of the trade opened on the candle before.
    losers.push(bar(22 + index * 2, 1.1006, 1.1007, 1.0975, 1.0992));
  }
  const candles = onOneDay([...warmup(), signalCandle(), ...losers]);
  const always = {
    entry: { long: { op: ">", left: "close", right: 1.0 } },
    stop: { type: "pips", pips: 10 },
    target: { type: "rr", r: 3 },
  };
  const unlimited = run(candles, always);
  const limited = run(candles, { ...always, risk: { maxDailyLosses: 2 } });
  assert.equal(unlimited.trades.length, 8);
  assert.ok(unlimited.trades.every((trade) => trade.exitReason === "Stop"));
  assert.equal(limited.trades.length, 2);
  assert.equal(limited.trades.filter((trade) => trade.pnl < 0).length, 2);
});

test("the minimum reward-to-risk is checked against the real fill, not the signal close", () => {
  const candles = [
    ...warmup(),
    signalCandle(),
    // Gaps up: filled at 1.1015, so the 2R target at 1.1025 is only 1R away.
    bar(21, 1.1015, 1.102, 1.101, 1.1018),
  ];
  const strict = run(candles, { filters: { minRewardRisk: 1.5 } });
  assert.equal(strict.totalTrades, 0);
  assert.equal(run(candles).totalTrades, 1);
});

test("a window only trades inside its start and end, and a trade may start before the cut", () => {
  const candles = [
    ...warmup(),
    signalCandle(),
    bar(21, 1.1005, 1.101, 1.1, 1.1008),
    bar(22, 1.1008, 1.103, 1.1006, 1.1028),
  ];
  const before = run(candles, {}, { endMs: START + 21 * HOUR });
  assert.equal(before.totalTrades, 0);
  const inside = run(candles, {}, { startMs: START + 19 * HOUR, endMs: START + 30 * HOUR });
  assert.equal(inside.totalTrades, 1);
  const after = run(candles, {}, { startMs: START + 22 * HOUR });
  assert.equal(after.totalTrades, 0);
});

test("earlier trades do not change when later candles change (no look-ahead)", () => {
  const candles = [
    ...warmup(),
    signalCandle(),
    bar(21, 1.1005, 1.101, 1.1, 1.1008),
    bar(22, 1.1008, 1.103, 1.1006, 1.1028),
    bar(23, 1.1028, 1.1031, 1.1026, 1.103),
    bar(24, 1.103, 1.1032, 1.1028, 1.1031),
  ];
  const distorted = candles.map((candle, index) =>
    index < 23 ? candle : { ...candle, open: 2, high: 3, low: 0.5, close: 1 },
  );
  const original = run(candles);
  const changed = run(distorted);
  assert.deepEqual(changed.trades[0], original.trades[0]);
});

test("short trades mirror long trades", () => {
  const candles = [
    ...Array.from({ length: 20 }, (_, index) => bar(index, 1.101, 1.1015, 1.1005, 1.101)),
    bar(20, 1.101, 1.1012, 1.0992, 1.0995),
    bar(21, 1.0995, 1.0998, 1.0988, 1.0992),
    bar(22, 1.0992, 1.0994, 1.097, 1.0975),
  ];
  const result = run(candles, {
    entry: { short: { op: "crossesBelow", left: "close", right: 1.1 } },
  });
  const trade = result.trades[0];
  assert.equal(trade.direction, "SELL");
  assert.equal(trade.exitReason, "Target");
  assert.ok(Math.abs(trade.netR - 2) < 1e-9);
});
