import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  getTimeframesForSchedule,
  getScheduledDailyApiCallUpperBound,
  getScheduledHourlyApiCallUpperBound,
  refreshSymbols,
  timeframesForSymbol,
  isForexMarketOpen,
  loadProjectEnv,
  refreshMarketData,
} from "../apps/api/scripts/refresh-market-data.mjs";
import { getInstrument, INSTRUMENT_SYMBOLS } from "../packages/shared/src/instruments/registry.mjs";

test("isForexMarketOpen enforces Sunday reopening grace period and weekly boundaries", () => {
  // EDT is UTC-4.
  // Sunday 2026-10-18:
  // 17:59 EDT = 21:59 UTC (closed)
  assert.equal(isForexMarketOpen(new Date("2026-10-18T21:59:00Z")), false);
  // 18:00 EDT = 22:00 UTC (weekly reopening; first hour is grace period, excluded from stale-candle checks)
  assert.equal(isForexMarketOpen(new Date("2026-10-18T22:00:00Z")), false);
  // 18:30 EDT = 22:30 UTC (grace period)
  assert.equal(isForexMarketOpen(new Date("2026-10-18T22:30:00Z")), false);
  // 18:59 EDT = 22:59 UTC (grace period)
  assert.equal(isForexMarketOpen(new Date("2026-10-18T22:59:00Z")), false);
  // 19:00 EDT = 23:00 UTC (grace period expired; market fully open for freshness checks)
  assert.equal(isForexMarketOpen(new Date("2026-10-18T23:00:00Z")), true);
  // 23:30 EDT = 2026-10-19T03:30 UTC
  assert.equal(isForexMarketOpen(new Date("2026-10-19T03:30:00Z")), true);

  // Weekdays:
  // Monday 10:00 EDT = 14:00 UTC
  assert.equal(isForexMarketOpen(new Date("2026-10-19T14:00:00Z")), true);
  // Thursday 15:00 EDT = 19:00 UTC
  assert.equal(isForexMarketOpen(new Date("2026-10-22T19:00:00Z")), true);

  // Friday close:
  // Friday 16:59 EDT = 20:59 UTC (open)
  assert.equal(isForexMarketOpen(new Date("2026-10-23T20:59:00Z")), true);
  // Friday 17:00 EDT = 21:00 UTC (closed)
  assert.equal(isForexMarketOpen(new Date("2026-10-23T21:00:00Z")), false);
  // Friday 18:00 EDT = 22:00 UTC (closed)
  assert.equal(isForexMarketOpen(new Date("2026-10-23T22:00:00Z")), false);

  // Saturday:
  // Saturday 12:00 EDT = 16:00 UTC (closed)
  assert.equal(isForexMarketOpen(new Date("2026-10-24T16:00:00Z")), false);
});

test("schedule refreshes all app timeframes within Tiingo hourly and daily limits", () => {
  assert.deepEqual(getTimeframesForSchedule("3,18,33,48 * * * *"), ["15min"]);
  assert.deepEqual(getTimeframesForSchedule("7 * * * *"), ["1h"]);
  assert.deepEqual(getTimeframesForSchedule("12 */4 * * *"), ["4h"]);
  assert.deepEqual(getTimeframesForSchedule("27 0 * * *"), ["1day"]);
  assert.deepEqual(getTimeframesForSchedule("manual-15min"), ["15min"]);
  assert.deepEqual(getTimeframesForSchedule("manual-1h"), ["1h"]);
  assert.deepEqual(getTimeframesForSchedule("manual-4h"), ["4h"]);
  assert.deepEqual(getTimeframesForSchedule("manual-1day"), ["1day"]);
  assert.equal(getScheduledHourlyApiCallUpperBound(), 28);
  assert.equal(getScheduledDailyApiCallUpperBound(), 508);
  // Every Tiingo market in the registry (FX with 15-minute candles, crypto and
  // stocks without) fits the free plan's 50 requests an hour.
  const tiingo = refreshSymbols().filter((symbol) => getInstrument(symbol).dataSource.startsWith("tiingo"));
  assert.ok(getScheduledHourlyApiCallUpperBound(tiingo) <= 50);
  assert.ok(getScheduledDailyApiCallUpperBound(tiingo) <= 800);
  assert.deepEqual(timeframesForSymbol("BTC/USD"), ["1h", "4h", "1day"]);
  assert.deepEqual(timeframesForSymbol("XAU/USD"), ["15min", "1h", "4h", "1day"]);
  assert.equal(refreshSymbols().length, INSTRUMENT_SYMBOLS.length, "every tradable market by default");
  assert.deepEqual(getTimeframesForSchedule(""), []);
  assert.throws(() => getTimeframesForSchedule("*/15 * * * *"), /Unrecognized MARKET_DATA_SCHEDULE/);
  assert.throws(() => getTimeframesForSchedule("17 */4 * * *"), /Unrecognized MARKET_DATA_SCHEDULE/);
  assert.throws(() => getTimeframesForSchedule("*/5 * * * *"), /Unrecognized MARKET_DATA_SCHEDULE/);
});

test("loadProjectEnv loads .env.local with precedence over .env and preserves existing env", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "trademind-env-test-"));
  const tmpDirUrl = pathToFileURL(tmpDir.endsWith(path.sep) ? tmpDir : `${tmpDir}${path.sep}`);

  try {
    await writeFile(
      path.join(tmpDir, ".env"),
      [
        "\uFEFFexport EXISTING_VAR=from_env",
        "ENV_ONLY_VAR=from_env",
        "SHARED_VAR=from_env",
        'QUOTED_VAR="hello world"',
        "INLINE_COMMENT=value # ignored",
        'QUOTED_HASH="value # preserved"',
        'ESCAPED_VALUE="first\\nsecond"',
        "# COMMENT_VAR=ignored",
      ].join("\n"),
    );

    await writeFile(
      path.join(tmpDir, ".env.local"),
      [
        "SHARED_VAR=from_local",
        "LOCAL_ONLY_VAR=from_local",
        "EXISTING_VAR=from_local",
      ].join("\n"),
    );

    const targetEnv = { EXISTING_VAR: "original_value" };
    await loadProjectEnv(targetEnv, tmpDirUrl);

    assert.equal(targetEnv.EXISTING_VAR, "original_value"); // Process env preserved
    assert.equal(targetEnv.SHARED_VAR, "from_local"); // .env.local overrides .env
    assert.equal(targetEnv.LOCAL_ONLY_VAR, "from_local"); // .env.local loaded
    assert.equal(targetEnv.ENV_ONLY_VAR, "from_env"); // .env loaded
    assert.equal(targetEnv.QUOTED_VAR, "hello world"); // quotes stripped
    assert.equal(targetEnv.INLINE_COMMENT, "value");
    assert.equal(targetEnv.QUOTED_HASH, "value # preserved");
    assert.equal(targetEnv.ESCAPED_VALUE, "first\nsecond");
    assert.equal(targetEnv.COMMENT_VAR, undefined); // comments ignored
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});


test("manual dispatch refreshes only the selected timeframe, including outside market hours", async () => {
  const originalFetch = globalThis.fetch;
  const ingestionCalls = [];
  const freshnessChecks = [];
  const checkedAt = new Date("2026-10-24T16:00:00.000Z");

  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    if (url.pathname === "/api/market/ingest") {
      ingestionCalls.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ candlesStored: 10 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.pathname === "/api/market") {
      freshnessChecks.push(url.searchParams.get("timeframe"));
      assert.equal(url.searchParams.get("limit"), "5", "the freshness check reads only the newest few candles");
      return new Response(
        JSON.stringify({
          latestCandleAt: checkedAt.toISOString(),
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.pathname.startsWith("/api/jobs/") && url.pathname !== "/api/jobs/run-strategies") {
      return new Response(JSON.stringify({ status: "succeeded", summary: {} }), { status: 200 });
    }
    if (url.pathname === "/api/jobs/run-strategies") {
      return new Response(JSON.stringify({ status: "succeeded", summary: { deployments: 0 } }), { status: 200 });
    }
    throw new Error(`Unexpected manual workflow request: ${url.toString()}`);
  };

  try {
    for (const timeframe of ["15min", "1h"]) {
      ingestionCalls.length = 0;
      freshnessChecks.length = 0;
      await refreshMarketData({
        apiUrl: "https://trademind-test.example",
        secret: "test-secret",
        requestDelayMs: 0,
        symbols: ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"],
        schedule: `manual-${timeframe}`,
        now: checkedAt,
      });
      assert.equal(ingestionCalls.length, 4);
      assert.ok(ingestionCalls.every((call) => call.timeframe === timeframe));
      assert.deepEqual(freshnessChecks, Array(4).fill(timeframe));
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("refresh fails when the API reports a stale stored candle during market hours", async () => {
  const originalFetch = globalThis.fetch;
  const checkedAt = new Date("2026-10-22T14:05:00.000Z");
  let freshnessChecks = 0;
  globalThis.fetch = async (input) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    if (url.pathname === "/api/market/ingest") {
      return new Response(JSON.stringify({ candlesStored: 10 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.pathname === "/api/market") {
      freshnessChecks += 1;
      return new Response(
        JSON.stringify({
          latestCandleAt: new Date(checkedAt.getTime() - 2 * 3_600_000).toISOString(),
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    throw new Error(`Unexpected refresh request: ${url.toString()}`);
  };

  try {
    await assert.rejects(
      refreshMarketData({
        apiUrl: "https://trademind-test.example",
        secret: "test-secret",
        requestDelayMs: 0,
        symbols: ["EUR/USD"],
        schedule: "3,18,33,48 * * * *",
        now: checkedAt,
      }),
      /Latest stored candle is 2\.0 hours old \(maximum 1\)/,
    );
    assert.equal(freshnessChecks, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("refresh rejects an API candle timestamp ahead of the checked clock", async () => {
  const originalFetch = globalThis.fetch;
  const checkedAt = new Date("2026-10-22T14:05:00.000Z");
  globalThis.fetch = async (input) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    if (url.pathname === "/api/market/ingest") {
      return new Response(JSON.stringify({ candlesStored: 10 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.pathname === "/api/market") {
      return new Response(
        JSON.stringify({
          latestCandleAt: new Date(checkedAt.getTime() + 60_000).toISOString(),
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    throw new Error(`Unexpected refresh request: ${url.toString()}`);
  };

  try {
    await assert.rejects(
      refreshMarketData({
        apiUrl: "https://trademind-test.example",
        secret: "test-secret",
        requestDelayMs: 0,
        symbols: ["EUR/USD"],
        schedule: "manual-1h",
        now: checkedAt,
      }),
      /Latest stored candle timestamp is in the future/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("refresh rejects a schedule that exceeds the configured daily request budget", async () => {
  await assert.rejects(
    refreshMarketData({
      apiUrl: "https://trademind-test.example",
      secret: "test-secret",
      requestDelayMs: 0,
      symbols: ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"],
      schedule: "7 * * * *",
      dailyApiCallBudget: 507,
      now: new Date("2026-10-22T14:05:00.000Z"),
    }),
    /could make up to 508 Tiingo requests per day, exceeding the daily budget of 507/,
  );
});

test("refresh rejects a schedule that exceeds the configured hourly request budget", async () => {
  await assert.rejects(
    refreshMarketData({
      apiUrl: "https://trademind-test.example",
      secret: "test-secret",
      requestDelayMs: 0,
      symbols: ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"],
      schedule: "7 * * * *",
      hourlyApiCallBudget: 27,
      now: new Date("2026-10-22T14:05:00.000Z"),
    }),
    /could make up to 28 Tiingo requests per hour, exceeding the hourly budget of 27/,
  );
});

test("hourly refresh syncs forward testing even when the forex market is closed", async () => {
  const originalFetch = globalThis.fetch;
  const checkedAt = new Date("2026-10-24T16:00:00.000Z");
  const ingestionCalls = [];
  const requestedMarketTimeframes = [];
  let autoSyncCalled = false;

  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    if (url.pathname === "/api/market/ingest") {
      const body = JSON.parse(init.body);
      ingestionCalls.push(body);
      const retentionLimit = { "15min": 3000, "1h": 10000, "4h": 1500, "1day": 1000 }[body.timeframe];
      return new Response(
        JSON.stringify({
          candlesStored: body.count,
          oldCandlesDeleted: 2,
          retentionLimit,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }

    if (url.pathname === "/api/market") {
      const timeframe = url.searchParams.get("timeframe");
      requestedMarketTimeframes.push(timeframe);
      const ageHours = { "15min": 0.25, "1h": 1, "4h": 4, "1day": 12 }[timeframe];
      return new Response(
        JSON.stringify({
          latestCandleAt: new Date(Date.now() - ageHours * 3_600_000).toISOString(),
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }

    if (url.pathname === "/api/paper-trades/auto") {
      autoSyncCalled = true;
      return new Response(
        JSON.stringify({ settledTrades: 0, newTrades: 0, openTradesCount: 0, totalForwardTrades: 0 }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }

    if (url.pathname.startsWith("/api/jobs/") && url.pathname !== "/api/jobs/run-strategies") {
      return new Response(JSON.stringify({ status: "succeeded", summary: {} }), { status: 200 });
    }
    if (url.pathname === "/api/jobs/run-strategies") {
      return new Response(JSON.stringify({ status: "succeeded", summary: { deployments: 0 } }), { status: 200 });
    }
    throw new Error(`Unexpected test request: ${url.toString()}`);
  };

  try {
    await refreshMarketData({
      apiUrl: "https://trademind-test.example",
      secret: "test-secret",
      requestDelayMs: 0,
      symbols: ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"],
      schedule: "7 * * * *",
      now: checkedAt,
    });

    assert.equal(ingestionCalls.length, 0);
    assert.equal(requestedMarketTimeframes.length, 0);
    assert.equal(autoSyncCalled, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("daily refresh uses one provider call per pair", async () => {
  const originalFetch = globalThis.fetch;
  const checkedAt = new Date("2026-10-22T00:30:00.000Z");
  const ingestionCalls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    if (url.pathname === "/api/market/ingest") {
      ingestionCalls.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ candlesStored: 10, oldCandlesDeleted: 0, retentionLimit: 1000 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.pathname === "/api/market") {
      return new Response(JSON.stringify({
        latestCandleAt: new Date(checkedAt.getTime() - 12 * 3_600_000).toISOString(),
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url.pathname.startsWith("/api/jobs/") && url.pathname !== "/api/jobs/run-strategies") {
      return new Response(JSON.stringify({ status: "succeeded", summary: {} }), { status: 200 });
    }
    if (url.pathname === "/api/jobs/run-strategies") {
      return new Response(JSON.stringify({ status: "succeeded", summary: { deployments: 0 } }), { status: 200 });
    }
    throw new Error(`Unexpected test request: ${url.toString()}`);
  };

  try {
    await refreshMarketData({
      apiUrl: "https://trademind-puce.vercel.app",
      secret: "test-secret",
      requestDelayMs: 0,
      symbols: ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"],
      schedule: "27 0 * * *",
      now: checkedAt,
    });
    assert.equal(ingestionCalls.length, 4);
    assert.ok(ingestionCalls.every((call) => call.timeframe === "1day"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("15-minute and 4-hour schedules refresh every pair without invoking forward-test sync", async () => {
  const originalFetch = globalThis.fetch;
  const checkedAt = new Date("2026-10-22T14:05:00.000Z");
  const ingestionCalls = [];
  const freshnessChecks = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    if (url.pathname === "/api/market/ingest") {
      ingestionCalls.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ candlesStored: 10 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.pathname === "/api/market") {
      const timeframe = url.searchParams.get("timeframe");
      freshnessChecks.push(timeframe);
      const ageHours = timeframe === "15min" ? 0.25 : 4;
      return new Response(JSON.stringify({
        latestCandleAt: new Date(checkedAt.getTime() - ageHours * 3_600_000).toISOString(),
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url.pathname.startsWith("/api/jobs/") && url.pathname !== "/api/jobs/run-strategies") {
      return new Response(JSON.stringify({ status: "succeeded", summary: {} }), { status: 200 });
    }
    if (url.pathname === "/api/jobs/run-strategies") {
      return new Response(JSON.stringify({ status: "succeeded", summary: { deployments: 0 } }), { status: 200 });
    }
    throw new Error(`Unexpected test request: ${url.toString()}`);
  };

  try {
    for (const [schedule, timeframe] of [
      ["3,18,33,48 * * * *", "15min"],
      ["12 */4 * * *", "4h"],
    ]) {
      ingestionCalls.length = 0;
      freshnessChecks.length = 0;
      await refreshMarketData({
        apiUrl: "https://trademind-api.example",
        secret: "test-secret",
        requestDelayMs: 0,
        symbols: ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"],
        schedule,
        now: checkedAt,
      });
      assert.equal(ingestionCalls.length, 4);
      assert.ok(ingestionCalls.every((call) => call.timeframe === timeframe));
      assert.deepEqual(freshnessChecks, Array(4).fill(timeframe));
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("at the weekend crypto still refreshes while FX is skipped, and crypto never asks for 15-minute candles", async () => {
  const originalFetch = globalThis.fetch;
  const saturday = new Date("2026-10-24T12:07:00.000Z");
  const ingestionCalls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    if (url.pathname === "/api/market/ingest") {
      ingestionCalls.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ candlesStored: 10 }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url.pathname === "/api/market") {
      return new Response(JSON.stringify({ latestCandleAt: new Date(saturday.getTime() - 3_600_000).toISOString() }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url.pathname.startsWith("/api/jobs/")) return new Response(JSON.stringify({ status: "succeeded", summary: { deployments: 0 } }), { status: 200 });
    if (url.pathname === "/api/paper-trades/auto") return new Response(JSON.stringify({ success: true }), { status: 200 });
    throw new Error(`Unexpected test request: ${url.toString()}`);
  };
  try {
    await refreshMarketData({ apiUrl: "https://trademind-test.example", secret: "s", requestDelayMs: 0, symbols: ["EUR/USD", "BTC/USD"], schedule: "7 * * * *", now: saturday });
    assert.deepEqual(ingestionCalls.map((call) => `${call.symbol} ${call.timeframe}`), ["BTC/USD 1h"]);
    assert.equal(ingestionCalls[0].count, 48, "each refresh re-fetches two days of hourly candles, filling any missed run");

    ingestionCalls.length = 0;
    await refreshMarketData({ apiUrl: "https://trademind-test.example", secret: "s", requestDelayMs: 0, symbols: ["BTC/USD"], schedule: "3,18,33,48 * * * *", now: saturday });
    assert.deepEqual(ingestionCalls, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
