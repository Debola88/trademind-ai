import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateSignalOutcomeR,
  MAX_SIGNAL_TRADE_HOLD_MS,
  recordSignalLog,
  resolveSignalOutcome,
  resolvePendingSignalLogs,
  wilsonInterval,
} from "../apps/api/src/lib/signal-log-store.ts";
import { TREND_PULLBACK_STRATEGY_VERSION } from "../packages/shared/src/strategy/trend-pullback.mjs";

test("signal outcome R subtracts modeled costs for long and short setups", () => {
  assert.equal(
    calculateSignalOutcomeR({
      direction: "BUY",
      entry: 1.1,
      stop: 1.09,
      exit: 1.12,
      costPips: 1.2,
      symbol: "EUR/USD",
    }),
    1.988,
  );
  assert.equal(
    calculateSignalOutcomeR({
      direction: "SELL",
      entry: 150,
      stop: 151,
      exit: 148,
      costPips: 1,
      symbol: "USD/JPY",
    }),
    1.99,
  );
});

test("signal outcome R rejects invalid initial risk or costs", () => {
  assert.throws(
    () =>
      calculateSignalOutcomeR({
        direction: "BUY",
        entry: 1.1,
        stop: 1.1,
        exit: 1.12,
        costPips: 1,
        symbol: "EUR/USD",
      }),
    /risk and costs must be valid/i,
  );
  assert.throws(
    () =>
      calculateSignalOutcomeR({
        direction: "SELL",
        entry: 1.1,
        stop: 1.11,
        exit: 1.09,
        costPips: -1,
        symbol: "EUR/USD",
      }),
    /risk and costs must be valid/i,
  );
});

test("filled trade keeps running past the entry window until its target", async () => {
  const signalTime = new Date("2026-10-30T00:00:00.000Z");
  const expiresAt = new Date("2026-10-30T02:00:00.000Z");
  let updateParams;
  const candleRows = [
    {
      candle_time: new Date("2026-10-30T01:00:00.000Z"),
      open: "1.1",
      high: "1.101",
      low: "1.099",
      close: "1.1005",
    },
    {
      candle_time: new Date("2026-10-30T02:00:00.000Z"),
      open: "1.1005",
      high: "1.12",
      low: "1.100",
      close: "1.11",
    },
  ];
  const client = {
    async query(sql, params) {
      if (sql.includes("FROM signal_log")) {
        return {
          rows: [{
            signal_key: "EUR/USD|H1|1793328000000",
            symbol: "EUR/USD",
            direction: "BUY",
            entry_timeframe: "H1",
            signal_time: signalTime,
            expires_at: expiresAt,
            entry_price: "1.1",
            stop_price: "1.09",
            target_price: "1.12",
          }],
        };
      }
      if (sql.includes("FROM market_candles")) return { rows: candleRows };
      if (sql.includes("UPDATE signal_log")) {
        updateParams = params;
        return { rowCount: 1 };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };

  const resolved = await resolvePendingSignalLogs(client, {
    now: new Date("2026-10-30T03:00:00.000Z"),
    costPips: () => 0,
  });
  assert.equal(resolved, 1);
  assert.equal(updateParams[0], "TARGET_HIT");
  assert.equal(updateParams[1], 2);
  assert.equal(updateParams[2].toISOString(), "2026-10-30T03:00:00.000Z");
  assert.ok(updateParams[2] > expiresAt);
});

test("signal remains pending until candles cover the expiry boundary", async () => {
  const signalTime = new Date("2026-10-30T00:00:00.000Z");
  let updated = false;
  const client = {
    async query(sql) {
      if (sql.includes("FROM signal_log")) {
        return {
          rows: [{
            signal_key: "EUR/USD|H1|1793328000000",
            symbol: "EUR/USD",
            direction: "BUY",
            entry_timeframe: "H1",
            signal_time: signalTime,
            expires_at: new Date("2026-10-30T02:00:00.000Z"),
            entry_price: "1.1",
            stop_price: "1.09",
            target_price: "1.12",
          }],
        };
      }
      if (sql.includes("FROM market_candles")) {
        return {
          rows: [{
            candle_time: new Date("2026-10-30T01:00:00.000Z"),
            open: "1.1",
            high: "1.101",
            low: "1.099",
            close: "1.1005",
          }],
        };
      }
      if (sql.includes("UPDATE signal_log")) {
        updated = true;
        return { rowCount: 1 };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };

  const resolved = await resolvePendingSignalLogs(client, {
    now: new Date("2026-10-30T02:00:00.000Z"),
    costPips: () => 0,
  });
  assert.equal(resolved, 0);
  assert.equal(updated, false);
});

test("signal resolver treats a same-candle stop and target as a stop", async () => {
  let updateParams;
  const client = {
    async query(sql, params) {
      if (sql.includes("FROM signal_log")) {
        return {
          rows: [{
            signal_key: "EUR/USD|H1|1793328000000",
            symbol: "EUR/USD",
            direction: "BUY",
            entry_timeframe: "H1",
            signal_time: new Date("2026-10-30T00:00:00.000Z"),
            expires_at: new Date("2026-10-30T02:00:00.000Z"),
            entry_price: "1.1",
            stop_price: "1.09",
            target_price: "1.12",
          }],
        };
      }
      if (sql.includes("FROM market_candles")) {
        return {
          rows: [{
            candle_time: new Date("2026-10-30T01:00:00.000Z"),
            open: "1.1",
            high: "1.13",
            low: "1.08",
            close: "1.11",
          }],
        };
      }
      if (sql.includes("UPDATE signal_log")) {
        updateParams = params;
        return { rowCount: 1 };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };

  const resolved = await resolvePendingSignalLogs(client, {
    now: new Date("2026-10-30T02:00:00.000Z"),
    costPips: () => 0,
  });
  assert.equal(resolved, 1);
  assert.equal(updateParams[0], "STOP_HIT");
  assert.equal(updateParams[1], -1);
});

test("Wilson intervals remain bounded and widen for small samples", () => {
  const small = wilsonInterval(25, 62);
  const large = wilsonInterval(250, 620);
  assert.ok(small);
  assert.ok(large);
  assert.ok(small.lowerPct >= 0);
  assert.ok(small.upperPct <= 100);
  assert.ok(small.upperPct - small.lowerPct > large.upperPct - large.lowerPct);
  assert.equal(wilsonInterval(0, 0), null);
});

function pendingSignal(overrides = {}) {
  return {
    signal_key: "EUR/USD|H1|1793328000000",
    symbol: "EUR/USD",
    direction: "BUY",
    entry_timeframe: "H1",
    signal_time: new Date("2026-10-30T00:00:00.000Z"),
    expires_at: new Date("2026-10-30T02:00:00.000Z"),
    entry_price: "1.1",
    entry_min: "1.099",
    entry_max: "1.101",
    stop_price: "1.09",
    target_price: "1.12",
    ...overrides,
  };
}

function candle(time, open, high, low, close) {
  return {
    candle_time: new Date(time),
    open: String(open),
    high: String(high),
    low: String(low),
    close: String(close),
  };
}

test("signal that never trades into its entry zone is NOT_FILLED with no R", () => {
  const outcome = resolveSignalOutcome(
    pendingSignal(),
    [
      // Price runs straight to target without returning to the zone.
      candle("2026-10-30T01:00:00.000Z", 1.105, 1.125, 1.104, 1.12),
      candle("2026-10-30T02:00:00.000Z", 1.12, 1.13, 1.119, 1.125),
    ],
    { now: new Date("2026-10-30T03:00:00.000Z"), costPips: 0 },
  );
  assert.equal(outcome.result, "NOT_FILLED");
  assert.equal(outcome.resultR, null);
  assert.equal(outcome.fill, null);
});

test("unfilled signal stays pending until candles cover the expiry", () => {
  const outcome = resolveSignalOutcome(
    pendingSignal(),
    [candle("2026-10-30T01:00:00.000Z", 1.105, 1.106, 1.104, 1.105)],
    { now: new Date("2026-10-30T02:30:00.000Z"), costPips: 0 },
  );
  assert.equal(outcome, null);
});

test("fill at the zone edge ignores a same-candle target but later target counts", () => {
  const sameCandle = resolveSignalOutcome(
    pendingSignal(),
    [
      // Opens above the zone, dips into it, and also tags the target: the
      // order is unknown, so the target is not credited on the fill candle.
      candle("2026-10-30T01:00:00.000Z", 1.105, 1.121, 1.1, 1.11),
      candle("2026-10-30T02:00:00.000Z", 1.11, 1.111, 1.109, 1.11),
    ],
    { now: new Date("2026-10-30T03:00:00.000Z"), costPips: 0 },
  );
  // Filled but neither stop nor target reached yet: the trade is still open.
  assert.equal(sameCandle, null);

  const laterCandle = resolveSignalOutcome(
    pendingSignal(),
    [
      candle("2026-10-30T01:00:00.000Z", 1.105, 1.106, 1.1, 1.102),
      candle("2026-10-30T02:00:00.000Z", 1.102, 1.121, 1.101, 1.12),
    ],
    { now: new Date("2026-10-30T03:00:00.000Z"), costPips: 0 },
  );
  assert.equal(laterCandle.result, "TARGET_HIT");
  assert.equal(laterCandle.fill.price, 1.101);
  // R is measured from the real fill, not the zone midpoint.
  assert.equal(laterCandle.resultR, Number((0.019 / 0.011).toFixed(6)));
});

test("resolver writes fill status, time and price", async () => {
  let updateParams;
  const client = {
    async query(sql, params) {
      if (sql.includes("FROM signal_log")) return { rows: [pendingSignal()] };
      if (sql.includes("FROM market_candles")) {
        return {
          rows: [
            candle("2026-10-30T01:00:00.000Z", 1.1, 1.121, 1.099, 1.12),
          ],
        };
      }
      if (sql.includes("UPDATE signal_log")) {
        updateParams = params;
        return { rowCount: 1 };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  const resolved = await resolvePendingSignalLogs(client, {
    now: new Date("2026-10-30T02:00:00.000Z"),
    costPips: () => 0,
  });
  assert.equal(resolved, 1);
  assert.equal(updateParams[0], "TARGET_HIT");
  assert.equal(updateParams[4], "FILLED");
  assert.equal(updateParams[5].toISOString(), "2026-10-30T01:00:00.000Z");
  assert.equal(updateParams[6], 1.1);
});

test("signal log is append-only and requires a zone and strategy version", async () => {
  let insertSql;
  const client = {
    async query(sql) {
      insertSql = sql;
      return { rowCount: 0 };
    },
  };
  const record = {
    signalKey: "EUR/USD|H1|1793328000000",
    symbol: "EUR/USD",
    direction: "BUY",
    strategyName: "Trend Pullback",
    strategyVersion: TREND_PULLBACK_STRATEGY_VERSION,
    entryTimeframe: "H1",
    signalTime: "2026-10-30T00:00:00.000Z",
    expiresAt: "2026-10-30T02:00:00.000Z",
    entry: 1.1,
    entryMin: 1.099,
    entryMax: 1.101,
    stop: 1.09,
    target: 1.12,
    ruleScore: 95,
    ruleGrade: "A",
    setup: {},
  };
  assert.equal(await recordSignalLog(record, client), false);
  assert.match(insertSql, /ON CONFLICT \(signal_key\) DO NOTHING/);
  assert.match(insertSql, /'server'/);
  await assert.rejects(
    recordSignalLog({ ...record, entryMin: 1.102 }, client),
    /entry zone and strategy version/,
  );
  await assert.rejects(
    recordSignalLog({ ...record, strategyVersion: "" }, client),
    /entry zone and strategy version/,
  );
});

test("filled trade with no stop or target closes at the hold cap", () => {
  const fillTime = Date.parse("2026-10-30T01:00:00.000Z");
  const hours = MAX_SIGNAL_TRADE_HOLD_MS / 3_600_000;
  const candles = Array.from({ length: hours + 2 }, (_, index) =>
    candle(new Date(fillTime + index * 3_600_000).toISOString(), 1.1, 1.101, 1.099, 1.1005),
  );
  const holdDeadline = new Date(fillTime + MAX_SIGNAL_TRADE_HOLD_MS);

  const outcome = resolveSignalOutcome(pendingSignal(), candles, {
    now: new Date(holdDeadline.getTime() + 2 * 3_600_000),
    costPips: 0,
  });
  assert.equal(outcome.result, "EXPIRED");
  assert.equal(outcome.resolvedAt.toISOString(), holdDeadline.toISOString());
  assert.equal(outcome.resultR, 0.05);

  const stillOpen = resolveSignalOutcome(pendingSignal(), candles.slice(0, 48), {
    now: new Date(fillTime + 48 * 3_600_000),
    costPips: 0,
  });
  assert.equal(stillOpen, null);
});
