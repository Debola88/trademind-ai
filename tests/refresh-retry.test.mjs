import assert from "node:assert/strict";
import test from "node:test";
import { refreshMarketData, weekdayHoursBetween } from "../apps/api/scripts/refresh-market-data.mjs";
import { getInstrument } from "../packages/shared/src/instruments/registry.mjs";
import { currentSession, openMinutesBetween } from "../packages/shared/src/instruments/trading-hours.mjs";

/**
 * Stubs the site's API. `ingest(symbol, timeframe, attempt)` returns { status, body };
 * the freshness endpoint reports `latest(symbol, timeframe)`.
 */
async function withApi({ ingest, latest }, run) {
  const originalFetch = globalThis.fetch;
  const attempts = new Map();
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    if (url.pathname === "/api/market/ingest") {
      const { symbol, timeframe } = JSON.parse(init.body);
      const key = `${symbol} ${timeframe}`;
      const attempt = (attempts.get(key) ?? 0) + 1;
      attempts.set(key, attempt);
      const { status, body } = ingest(symbol, timeframe, attempt);
      return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    }
    if (url.pathname === "/api/market") {
      return new Response(JSON.stringify({ latestCandleAt: latest(url.searchParams.get("symbol"), url.searchParams.get("timeframe")) }), { status: 200 });
    }
    if (url.pathname.startsWith("/api/jobs/")) return new Response(JSON.stringify({ status: "succeeded", summary: { deployments: 0 } }), { status: 200 });
    if (url.pathname === "/api/paper-trades/auto") return new Response(JSON.stringify({ success: true }), { status: 200 });
    throw new Error(`Unexpected request: ${url}`);
  };
  try {
    return await run(attempts);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

const ok = { status: 200, body: { candlesStored: 5 } };
const oanda504 = { status: 502, body: { error: "OANDA request failed (HTTP 504)." } };
const options = (overrides) => ({
  apiUrl: "https://corra.example",
  secret: "test-secret",
  requestDelayMs: 0,
  retryDelaysMs: [0, 0],
  schedule: "manual-15min",
  ...overrides,
});

test("an OANDA 504 that clears on retry is not a failure", async () => {
  const now = new Date("2026-12-08T10:33:00.000Z");
  await withApi(
    { ingest: (_symbol, _timeframe, attempt) => (attempt === 1 ? oanda504 : ok), latest: () => new Date(now.getTime() - 20 * 60_000).toISOString() },
    async (attempts) => {
      await refreshMarketData(options({ symbols: ["US30"], now }));
      assert.equal(attempts.get("US30 15min"), 2);
    },
  );
});

test("a lasting outage still fails after the retries, with OANDA's message", async () => {
  const now = new Date("2026-12-08T10:33:00.000Z");
  await withApi({ ingest: () => oanda504, latest: () => now.toISOString() }, async (attempts) => {
    await assert.rejects(refreshMarketData(options({ symbols: ["US30"], now })), /US30 15min: OANDA request failed \(HTTP 504\)/);
    assert.equal(attempts.get("US30 15min"), 3);
  });
});

test("errors that will not go away are not retried, and the run's retries are capped", async () => {
  const now = new Date("2026-12-08T10:33:00.000Z");
  await withApi({ ingest: () => ({ status: 400, body: { error: "Unsupported market." } }), latest: () => now.toISOString() }, async (attempts) => {
    await assert.rejects(refreshMarketData(options({ symbols: ["US30"], now })), /Unsupported market/);
    assert.equal(attempts.get("US30 15min"), 1);
  });
  await withApi({ ingest: () => oanda504, latest: () => now.toISOString() }, async (attempts) => {
    await assert.rejects(refreshMarketData(options({ symbols: ["US30", "UK100"], now, retryBudget: 1 })));
    // One retry for the whole run: the first market uses it, the second gets none.
    assert.equal(attempts.get("US30 15min") + attempts.get("UK100 15min"), 3);
  });
});

test("US stocks on 4h are not stale overnight (the 17:03 AAPL alarm)", async () => {
  const now = new Date("2026-12-08T17:03:00.000Z");
  const latest = new Date(now.getTime() - 20.1 * 3_600_000).toISOString();
  await withApi({ ingest: () => ok, latest: () => latest }, async () => {
    await refreshMarketData(options({ symbols: ["AAPL"], now, schedule: "manual-4h" }));
  });
});

test("GER40 just after its overnight close is not judged yet (the 01:18 alarm)", async () => {
  const now = new Date("2026-12-09T01:18:00.000Z");
  const latest = new Date(now.getTime() - 3.6 * 3_600_000).toISOString();
  await withApi({ ingest: () => ok, latest: () => latest }, async () => {
    await refreshMarketData(options({ symbols: ["GER40"], now }));
  });
  // Later in the session the same gap is reported.
  const later = new Date("2026-12-09T05:18:00.000Z");
  await withApi({ ingest: () => ok, latest: () => new Date(later.getTime() - 3.6 * 3_600_000).toISOString() }, async () => {
    await assert.rejects(refreshMarketData(options({ symbols: ["GER40"], now: later })), /GER40 15min: Latest stored candle is 3\.6 hours old \(maximum 1\)/);
  });
});

test("genuinely stale data during trading is still reported", async () => {
  const now = new Date("2026-12-09T12:33:00.000Z");
  await withApi({ ingest: () => ok, latest: () => new Date(now.getTime() - 2 * 3_600_000).toISOString() }, async () => {
    await assert.rejects(refreshMarketData(options({ symbols: ["XAU/USD"], now })), /XAU\/USD 15min: Latest stored candle is 2\.0 hours old \(maximum 1\)/);
  });
});

test("open time between two moments, and the current session", () => {
  const aapl = getInstrument("AAPL");
  // Monday 7 Dec 21:00 UTC (after the close) to Tuesday 17:03 UTC: open 14:30-17:03 only.
  const minutes = openMinutesBetween(aapl, new Date("2026-12-07T21:00:00Z"), new Date("2026-12-08T17:03:00Z"));
  assert.ok(Math.abs(minutes - 153) <= 5, String(minutes));
  const ger40 = getInstrument("GER40");
  const session = currentSession(ger40, new Date("2026-12-09T01:18:00Z"));
  assert.ok(session.openFor >= 60 && session.openFor <= 65, JSON.stringify(session));
  assert.ok(session.closedBefore >= 190, JSON.stringify(session));
  assert.deepEqual(currentSession(aapl, new Date("2026-12-08T03:00:00Z")), { openFor: 0, closedBefore: 0 });
});

test("Tiingo markets are not retried at the provider (their request budget is limited)", async () => {
  const now = new Date("2026-12-08T10:33:00.000Z");
  await withApi({ ingest: () => ({ status: 502, body: { error: "Tiingo request failed (HTTP 503)." } }), latest: () => now.toISOString() }, async (attempts) => {
    await assert.rejects(refreshMarketData(options({ symbols: ["EUR/USD"], now })));
    assert.equal(attempts.get("EUR/USD 15min"), 1);
  });
});

test("no retry starts once the run's retry window has passed", async () => {
  const now = new Date("2026-12-08T10:33:00.000Z");
  await withApi({ ingest: () => oanda504, latest: () => now.toISOString() }, async (attempts) => {
    await assert.rejects(refreshMarketData(options({ symbols: ["US30"], now, retryWindowMs: 0 })));
    assert.equal(attempts.get("US30 15min"), 1);
  });
});

test("a one-off server error while reading the stored candles is retried, for any market", async () => {
  const now = new Date("2026-12-08T10:33:00.000Z");
  const originalFetch = globalThis.fetch;
  let reads = 0;
  globalThis.fetch = async (input) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    if (url.pathname === "/api/market/ingest") return new Response(JSON.stringify({ candlesStored: 1 }), { status: 200 });
    if (url.pathname === "/api/market") {
      reads += 1;
      return reads === 1
        ? new Response(JSON.stringify({ error: "Price history is temporarily unavailable." }), { status: 503 })
        : new Response(JSON.stringify({ latestCandleAt: new Date(now.getTime() - 10 * 60_000).toISOString() }), { status: 200 });
    }
    return new Response(JSON.stringify({ status: "succeeded", summary: { deployments: 0 } }), { status: 200 });
  };
  try {
    await refreshMarketData(options({ symbols: ["EUR/USD"], now }));
    assert.equal(reads, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("daily candles are judged in weekday hours; intraday alerts say how many hours were trading time", async () => {
  // Wednesday 9 Dec 18:00 UTC, US market open: a daily candle 60 hours old is missing two days.
  const wednesday = new Date("2026-12-09T18:00:00.000Z");
  await withApi({ ingest: () => ok, latest: () => new Date(wednesday.getTime() - 60 * 3_600_000).toISOString() }, async () => {
    await assert.rejects(refreshMarketData(options({ symbols: ["AAPL"], now: wednesday, schedule: "manual-1day" })), /AAPL 1day: Latest stored candle is 60\.0 hours old \(maximum 52\)/);
  });
  // A 4h stock candle three days old during trading: the message gives both numbers.
  await withApi({ ingest: () => ok, latest: () => new Date(wednesday.getTime() - 72 * 3_600_000).toISOString() }, async () => {
    await assert.rejects(
      refreshMarketData(options({ symbols: ["AAPL"], now: wednesday, schedule: "manual-4h" })),
      /AAPL 4h: Latest stored candle is 72\.0 hours old, \d+\.\d of them while the market was open \(maximum 10 open hours\)/,
    );
  });
});

test("weekday hours skip Saturdays and Sundays", () => {
  const at = (iso) => new Date(iso);
  assert.equal(weekdayHoursBetween(at("2026-12-11T00:00:00Z"), at("2026-12-12T00:00:00Z")), 24, "all of Friday");
  assert.equal(weekdayHoursBetween(at("2026-12-11T00:00:00Z"), at("2026-12-14T00:27:00Z")), 24 + 0.45, "Friday's candle on Monday just after midnight");
  assert.equal(weekdayHoursBetween(at("2026-12-12T06:00:00Z"), at("2026-12-13T20:00:00Z")), 0, "a weekend alone");
  assert.equal(weekdayHoursBetween(at("2026-12-14T00:00:00Z"), at("2026-12-14T00:00:00Z")), 0);
});

test("the daily run refreshes markets that are closed at 00:27 UTC, and a stale daily candle on one is reported", async () => {
  // Tuesday 00:27 UTC: London and Frankfurt are closed, which used to skip them and leave their daily candles to go stale.
  const tuesday = new Date("2026-12-15T00:27:00.000Z");
  const seen = [];
  await withApi({ ingest: (symbol) => { seen.push(symbol); return ok; }, latest: () => new Date(tuesday.getTime() - 24 * 3_600_000).toISOString() }, async () => {
    await refreshMarketData(options({ symbols: ["UK100", "GER40", "BRENT", "AAPL"], now: tuesday, schedule: "27 0 * * *" }));
  });
  assert.deepEqual(seen.sort(), ["AAPL", "BRENT", "GER40", "UK100"]);
  // The same market with a candle from 17 days ago is a failure, not a silent "succeeded".
  await withApi({ ingest: () => ok, latest: () => "2026-11-30T00:00:00.000Z" }, async () => {
    await assert.rejects(refreshMarketData(options({ symbols: ["UK100"], now: tuesday, schedule: "27 0 * * *" })), /UK100 1day: Latest stored candle is .* hours old/);
  });
  // Monday just after midnight with Friday's candle is on time.
  const monday = new Date("2026-12-14T00:27:00.000Z");
  await withApi({ ingest: () => ok, latest: () => "2026-12-11T00:00:00.000Z" }, async () => {
    await refreshMarketData(options({ symbols: ["UK100"], now: monday, schedule: "27 0 * * *" }));
  });
});
