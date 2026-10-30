import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateSignalOutcomeR,
  resolvePendingSignalLogs,
  wilsonInterval,
} from "../apps/api/src/lib/signal-log-store.ts";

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

test("signal expiry waits for post-expiry candle coverage and ignores later hits", async () => {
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
  assert.equal(updateParams[0], "EXPIRED");
  assert.equal(updateParams[1], 0.05);
  assert.equal(updateParams[2].toISOString(), expiresAt.toISOString());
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
