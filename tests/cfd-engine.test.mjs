import assert from "node:assert/strict";
import test from "node:test";
import { runStrategyBacktest } from "../packages/shared/src/backtest/engine.mjs";
import { compileStrategy } from "../packages/shared/src/strategy-dsl/interpreter.mjs";
import { validateStrategy } from "../packages/shared/src/strategy-dsl/schema.mjs";
import { requireInstrument, usdConversionSymbol } from "../packages/shared/src/instruments/registry.mjs";
import { rolloverDays } from "../packages/shared/src/instruments/trading-hours.mjs";
import { authorizeCandleRequest, PLAN_LIMITS } from "../packages/shared/src/tester/entitlements.mjs";
import { checkMarketAccess } from "../packages/shared/src/instruments/market-access.mjs";
import { isConversionDownload } from "../apps/api/src/lib/tester-store.ts";

const HOUR = 3_600_000;

/** Flat hourly candles around `price`, so stops and targets set far away are never hit. */
function flatCandles(startIso, count, price = 100, range = price * 0.005) {
  const start = Date.parse(startIso);
  return Array.from({ length: count }, (_, index) => ({
    time: new Date(start + index * HOUR).toISOString(),
    open: price,
    high: price + range,
    low: price - range,
    close: price,
  }));
}

/** Buys on every candle; the engine's one-trade-at-a-time rule keeps it to one position. */
function alwaysLong(extra = {}) {
  return compileStrategy({
    meta: { name: "Always long" },
    entryTimeframe: "H1",
    series: { close: { type: "price", field: "close" } },
    entry: { long: { op: ">", left: "close", right: 0 } },
    stop: { type: "points", points: 5 },
    target: { type: "rr", r: 2 },
    timeStopCandles: 30,
    ...extra,
  });
}

const noCosts = { spreadPips: 0, slippagePips: 0, commissionPerLotPerSideUsd: 0 };

test("a points stop is measured in the instrument's own point size", () => {
  assert.equal(validateStrategy({ ...alwaysLong().definition, stop: { type: "points", points: 0 } }).valid, false);
  const result = runStrategyBacktest({ compiled: alwaysLong(), symbol: "US500", entryCandles: flatCandles("2026-11-23T00:00:00Z", 60, 100, 0.5), ...noCosts });
  const trade = result.trades[0];
  // US500 points are 1.0, so a 5-point stop below a 100 close is 95.
  assert.equal(trade.stopLoss, 95);
  assert.equal(trade.takeProfit, 110);
});

test("financing is charged per rollover only when asked for", () => {
  const candles = flatCandles("2026-11-23T00:00:00Z", 60, 100, 0.5); // Monday onwards
  const base = { compiled: alwaysLong(), symbol: "US500", entryCandles: candles, ...noCosts };
  const without = runStrategyBacktest(base);
  const withFinancing = runStrategyBacktest({ ...base, chargeFinancing: true });

  const plain = without.trades[0];
  const charged = withFinancing.trades[0];
  assert.equal(plain.financingUsd, 0);
  assert.equal(plain.exitReason, "Time stop");

  // $100 risk / 5 points at $1 a point = 20 lots of a 100 index = $2,000 notional.
  const days = rolloverDays(Date.parse(charged.entryTime), Date.parse(charged.exitTime) + HOUR, 5);
  assert.ok(days >= 1, "the trade should cross at least one rollover");
  const expected = 2000 * (-750 / 10_000) * (days / 365);
  assert.ok(Math.abs(charged.financingUsd - expected) < 1e-9, `${charged.financingUsd} vs ${expected}`);
  assert.ok(Math.abs(charged.pnl - (plain.pnl + expected)) < 1e-9);
  assert.ok(withFinancing.financingUsd < 0);
});

test("the weekend rule closes on the last candle before Friday's close and opens nothing into it", () => {
  // Friday 27 Nov 2026: EUR/USD shuts at 17:00 New York = 22:00 UTC.
  const candles = flatCandles("2026-11-26T00:00:00Z", 46, 1.1, 0.0005);
  const compiled = alwaysLong({ stop: { type: "pips", pips: 50 }, timeStopCandles: 500, filters: { avoidWeekendHold: true } });
  const result = runStrategyBacktest({ compiled, symbol: "EUR/USD", entryCandles: candles, ...noCosts });
  const trade = result.trades[0];
  assert.equal(trade.exitReason, "Weekend close");
  // The candle that starts 21:00 UTC ends exactly at the close.
  assert.equal(trade.exitTime, "2026-11-27T21:00:00.000Z");
  assert.equal(result.trades.length, 1, "no new trade is opened on the final candle");

  const holding = runStrategyBacktest({ compiled: alwaysLong({ stop: { type: "pips", pips: 50 }, timeStopCandles: 500 }), symbol: "EUR/USD", entryCandles: candles, ...noCosts });
  assert.equal(holding.trades[0].result, "Open");
});

test("markets quoted in euros need an exchange rate, and use it", () => {
  const candles = flatCandles("2026-11-23T00:00:00Z", 40, 18_000, 5);
  const compiled = alwaysLong({ stop: { type: "points", points: 50 } });
  assert.throws(() => runStrategyBacktest({ compiled, symbol: "GER40", entryCandles: candles, ...noCosts }), /EUR/);

  assert.equal(usdConversionSymbol(requireInstrument("GER40")), "EUR/USD");
  const result = runStrategyBacktest({ compiled, symbol: "GER40", entryCandles: candles, conversionRates: { "EUR/USD": 1.25 }, ...noCosts });
  // $100 risk / (50 points x EUR 1 x 1.25) = 1.6 lots.
  assert.ok(Math.abs(result.trades[0].lots - 1.6) < 1e-9);
});

test("entries wait for the configured time after a market reopens", () => {
  // Two sessions separated by a 10-hour gap.
  const first = flatCandles("2026-11-23T00:00:00Z", 20, 100, 0.5);
  const second = flatCandles("2026-11-24T06:00:00Z", 20, 100, 0.5);
  const compiled = alwaysLong({ filters: { avoidOpenGapMinutes: 120 }, timeStopCandles: 2 });
  const prepared = compiled.prepare({ entryCandles: [...first, ...second], pipSize: 1 });
  // Index 20 is the first candle after the gap; its close is 60 minutes in.
  assert.equal(prepared.entry(20), null);
  assert.equal(prepared.entry(21), null); // 120 minutes: still within the wait
  assert.notEqual(prepared.entry(22), null);
  // The first session in the data is not treated as a reopening.
  assert.notEqual(prepared.entry(15), null);
});

test("existing FX results are unchanged by the instrument registry", () => {
  const candles = flatCandles("2026-11-23T00:00:00Z", 60, 150, 0.05);
  const compiled = alwaysLong({ stop: { type: "pips", pips: 20 } });
  const result = runStrategyBacktest({ compiled, symbol: "USD/JPY", entryCandles: candles, ...noCosts });
  // The original formula: 100,000 x 0.01 / price per pip per lot.
  const pipValue = (100_000 * 0.01) / 150;
  assert.ok(Math.abs(result.trades[0].lots - 100 / (20 * pipValue)) < 1e-9);
});

// ---------------------------------------------------------------- access

test("exchange-rate candles are served for a tested market's conversion pair only", () => {
  const run = { pairs: ["GER40"] };
  assert.equal(isConversionDownload(run, { symbol: "EUR/USD", timeframe: "D1" }), true);
  assert.equal(isConversionDownload(run, { symbol: "EUR/USD", timeframe: "H1" }), false);
  assert.equal(isConversionDownload(run, { symbol: "GBP/USD", timeframe: "D1" }), false);
  assert.equal(isConversionDownload({ pairs: ["EUR/USD"] }, { symbol: "EUR/USD", timeframe: "D1" }), false);

  // Free plans include only EUR/USD, but conversion closes are reference data.
  assert.equal(authorizeCandleRequest(PLAN_LIMITS.free, { symbol: "GBP/USD", timeframe: "D1" }).ok, false);
  assert.equal(authorizeCandleRequest(PLAN_LIMITS.free, { symbol: "GBP/USD", timeframe: "D1", purpose: "conversion" }).ok, true);
  assert.equal(authorizeCandleRequest(PLAN_LIMITS.free, { symbol: "GBP/USD", timeframe: "H1", purpose: "conversion" }).ok, false);
});

test("CFD access needs the switch, an allowed country and the accepted warning", () => {
  const fxOnly = checkMarketAccess({ symbols: ["EUR/USD"], cfdEnabled: false, country: null, cfdRiskAccepted: false });
  assert.equal(fxOnly.ok, true);
  const base = { symbols: ["EUR/USD", "XAU/USD"], cfdEnabled: true, country: "NG", cfdRiskAccepted: true };
  assert.equal(checkMarketAccess(base).ok, true);
  assert.equal(checkMarketAccess({ ...base, cfdEnabled: false }).code, "CFD_DISABLED");
  assert.equal(checkMarketAccess({ ...base, country: null }).code, "COUNTRY_REQUIRED");
  assert.equal(checkMarketAccess({ ...base, country: "US" }).code, "CFD_RESTRICTED");
  assert.equal(checkMarketAccess({ ...base, cfdRiskAccepted: false }).code, "CFD_RISK_NOT_ACCEPTED");
  assert.equal(checkMarketAccess({ ...base, symbols: ["DOGE"] }).code, "UNKNOWN_MARKET");
});
