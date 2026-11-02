import assert from "node:assert/strict";
import test from "node:test";
import {
  fetchTiingoCandles,
  fetchTiingoFxQuote,
  parseTiingoCandle,
  parseTiingoFxQuote,
  toTiingoTicker,
  tiingoResampleFrequency,
} from "../apps/api/src/lib/tiingo-market-data.mjs";

test("Tiingo pair and timeframe mapping match the stored market-data intervals", () => {
  assert.equal(toTiingoTicker("EUR/USD"), "EURUSD");
  assert.equal(toTiingoTicker("USD/JPY"), "USDJPY");
  assert.deepEqual(tiingoResampleFrequency, {
    "15min": "15min",
    "1h": "1hour",
    "4h": "4hour",
    "1day": "1day",
  });
});

test("Tiingo candles are normalized, validated, and invalid OHLC rows are skipped", () => {
  assert.deepEqual(
    parseTiingoCandle({
      date: "2026-10-24T10:00:00+01:00",
      open: "1.1",
      high: "1.2",
      low: "1.0",
      close: "1.15",
    }),
    {
      time: "2026-10-24T09:00:00.000Z",
      candle: {
        time: "2026-10-24T09:00:00.000Z",
        open: 1.1,
        high: 1.2,
        low: 1,
        close: 1.15,
      },
    },
  );
  assert.equal(
    parseTiingoCandle({
      date: "2026-10-24T10:00:00Z",
      open: 1.1,
      high: 1.05,
      low: 1.0,
      close: 1.15,
    }).candle,
    null,
  );
  assert.throws(() => parseTiingoCandle({ open: 1, close: 1 }), /without a date/);
});

test("Tiingo FX quotes validate bid, ask, and timestamp", () => {
  assert.deepEqual(
    parseTiingoFxQuote([{
      bidPrice: "1.101",
      askPrice: "1.102",
      quoteTimestamp: "2026-10-24T10:00:00+01:00",
    }]),
    {
      bid: 1.101,
      ask: 1.102,
      quoteTimestamp: "2026-10-24T09:00:00.000Z",
    },
  );
  assert.throws(
    () => parseTiingoFxQuote({ bidPrice: 1.2, askPrice: 1.1, quoteTimestamp: "2026-10-24T10:00:00Z" }),
    /incomplete or invalid/,
  );
  assert.throws(() => parseTiingoFxQuote([]), /invalid FX quote/);
});

test("Tiingo FX quote request uses the authenticated top-of-book endpoint", async () => {
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async (input, init) => {
    requested.push({ url: new URL(input), init });
    return new Response(
      JSON.stringify([{
        bidPrice: 1.101,
        askPrice: 1.102,
        quoteTimestamp: "2026-10-24T10:00:00Z",
      }]),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  try {
    const quote = await fetchTiingoFxQuote({
      apiKey: "test-tiingo-key",
      symbol: "EUR/USD",
    });
    assert.equal(quote.bid, 1.101);
    assert.equal(quote.ask, 1.102);
    assert.equal(requested[0].url.pathname, "/tiingo/fx/EURUSD/top");
    assert.equal(requested[0].init.headers.authorization, "Token test-tiingo-key");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Tiingo request uses token auth, normalized FX symbol, resampling, and requested tail", async () => {
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async (input, init) => {
    requested.push({ url: new URL(input), init });
    return new Response(
      JSON.stringify([
        {
          date: "2026-10-23T10:00:00Z",
          open: 1.1,
          high: 1.12,
          low: 1.09,
          close: 1.11,
        },
        {
          date: "2026-10-23T11:00:00Z",
          open: 1.11,
          high: 1.13,
          low: 1.1,
          close: 1.12,
        },
        {
          date: "2026-10-23T12:00:00Z",
          open: 1.12,
          high: 1.14,
          low: 1.11,
          close: 1.13,
        },
      ]),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  try {
    const result = await fetchTiingoCandles({
      apiKey: "test-tiingo-key",
      symbol: "EUR/USD",
      timeframe: "1h",
      count: 2,
      now: new Date("2026-10-24T12:00:00Z"),
    });

    assert.equal(result.candles.length, 2);
    assert.equal(result.candles[0].time, "2026-10-23T11:00:00.000Z");
    assert.equal(requested.length, 1);
    assert.equal(
      requested[0].url.pathname,
      "/tiingo/fx/EURUSD/prices",
    );
    assert.equal(requested[0].url.searchParams.get("resampleFreq"), "1hour");
    assert.equal(requested[0].url.searchParams.get("format"), "json");
    assert.equal(requested[0].url.searchParams.has("token"), false);
    assert.equal(
      requested[0].init.headers.authorization,
      "Token test-tiingo-key",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Tiingo authentication failures are reported without retrying or exposing tokens", async () => {
  const originalFetch = globalThis.fetch;
  let requestCount = 0;
  globalThis.fetch = async () => {
    requestCount += 1;
    return new Response("Unauthorized", { status: 401 });
  };

  try {
    await assert.rejects(
      fetchTiingoCandles({
        apiKey: "do-not-leak",
        symbol: "EUR/USD",
        timeframe: "1h",
        count: 1,
      }),
      (error) => {
        assert.match(error.message, /HTTP 401/);
        assert.doesNotMatch(error.message, /do-not-leak/);
        return true;
      },
    );
    assert.equal(requestCount, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Tiingo candle fetch continues when a response stops short of the present", async () => {
  const originalFetch = globalThis.fetch;
  const requestedStarts = [];
  const hourly = (start, count) =>
    Array.from({ length: count }, (_, index) => {
      const time = new Date(Date.parse(start) + index * 3_600_000).toISOString();
      return { date: time, open: 1.1, high: 1.11, low: 1.09, close: 1.105 };
    });
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    requestedStarts.push(url.searchParams.get("startDate"));
    // First page is truncated a month before the end; second reaches the end.
    const body = requestedStarts.length === 1
      ? hourly("2026-08-01T00:00:00.000Z", 24 * 30)
      : hourly("2026-08-31T00:00:00.000Z", 24 * 54);
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  try {
    const result = await fetchTiingoCandles({
      apiKey: "test-tiingo-key",
      symbol: "EUR/USD",
      timeframe: "1h",
      count: 2000,
      now: new Date("2026-10-24T00:00:00Z"),
    });
    assert.equal(requestedStarts.length, 2);
    assert.equal(requestedStarts[1], "2026-08-31T00:00:00.000Z");
    assert.equal(result.candles.at(-1).time, "2026-10-23T23:00:00.000Z");
    assert.equal(new Set(result.candles.map((candle) => candle.time)).size, result.candles.length);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
