import assert from "node:assert/strict";
import test from "node:test";
import {
  ASSET_CLASSES,
  getInstrument,
  INSTRUMENTS,
  matchBrokerSymbol,
  requireInstrument,
} from "../packages/shared/src/instruments/registry.mjs";
import {
  conversionRate,
  financingAmount,
  pointValuePerLot,
  positionSize,
} from "../packages/shared/src/instruments/sizing.mjs";
import {
  isMarketOpen,
  marketStatus,
  minutesUntilWeeklyClose,
  rolloverDays,
  weeklyCloseMinute,
} from "../packages/shared/src/instruments/trading-hours.mjs";

const close = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);

// ---------------------------------------------------------------- registry

test("every instrument is complete and internally consistent", () => {
  const symbols = new Set();
  for (const instrument of INSTRUMENTS) {
    assert.ok(!symbols.has(instrument.symbol), `${instrument.symbol} is listed twice`);
    symbols.add(instrument.symbol);
    assert.ok(ASSET_CLASSES.includes(instrument.assetClass), instrument.symbol);
    assert.match(instrument.quoteCurrency, /^[A-Z]{3}$/, instrument.symbol);
    for (const key of ["pipSize", "contractSize", "minLots", "lotStep", "maxLeverageRetail"]) {
      assert.ok(instrument[key] > 0, `${instrument.symbol}.${key}`);
    }
    assert.ok(instrument.minLots >= instrument.lotStep, `${instrument.symbol} minimum is below one step`);
    assert.ok(Number.isInteger(instrument.priceDecimals) && 10 ** -instrument.priceDecimals <= instrument.pipSize, instrument.symbol);
    assert.ok(instrument.tradingHours.sessions.length > 0, instrument.symbol);
    assert.doesNotThrow(() => new Intl.DateTimeFormat("en-US", { timeZone: instrument.tradingHours.tz }));
  }
});

test("the original four pairs keep their original pip sizes and costs", () => {
  assert.equal(requireInstrument("EUR/USD").pipSize, 0.0001);
  assert.equal(requireInstrument("USD/JPY").pipSize, 0.01);
  assert.deepEqual({ ...requireInstrument("GBP/USD").defaultCosts }, { spreadPoints: 0.4, slippagePoints: 0.2, commissionPerLotPerSide: 3.5 });
  assert.equal(getInstrument("NOPE"), null);
  assert.throws(() => requireInstrument("NOPE"), /Unknown instrument/);
});

test("broker symbols with suffixes and aliases resolve to the right instrument", () => {
  assert.equal(matchBrokerSymbol("oanda", "XAU_USD")?.symbol, "XAU/USD");
  assert.equal(matchBrokerSymbol("metaapi", "XAUUSDm")?.symbol, "XAU/USD");
  assert.equal(matchBrokerSymbol("metaapi", "EURUSD.r")?.symbol, "EUR/USD");
  assert.equal(matchBrokerSymbol("capital", "US100")?.symbol, "NAS100");
  assert.equal(matchBrokerSymbol("ig", "GOLD")?.symbol, "XAU/USD");
  assert.equal(matchBrokerSymbol("metaapi", "#AAPL")?.symbol, "AAPL");
  assert.equal(matchBrokerSymbol("metaapi", "COFFEE"), null);
});

// ---------------------------------------------------------------- money

test("point values match the hand-worked figures", () => {
  // EUR/USD: 100,000 x 0.0001 = $10 per pip per lot.
  close(pointValuePerLot(requireInstrument("EUR/USD"), 1.08), 10);
  // USD/JPY at 150: 100,000 x 0.01 = 1,000 JPY = $6.667.
  close(pointValuePerLot(requireInstrument("USD/JPY"), 150), 1000 / 150);
  // Gold: 100 oz x $0.01 = $1 per point per lot.
  close(pointValuePerLot(requireInstrument("XAU/USD"), 2400), 1);
  // GER40 is quoted in euros: EUR 1 per point, at EUR/USD 1.10 that is $1.10.
  close(pointValuePerLot(requireInstrument("GER40"), 18_000, "USD", { "EUR/USD": 1.1 }), 1.1);
  // UK100 for a EUR account: GBP 1 via USD.
  close(pointValuePerLot(requireInstrument("UK100"), 8_000, "EUR", { "GBP/USD": 1.27, "EUR/USD": 1.1 }), 1.27 / 1.1);
});

test("conversion explains exactly which rate is missing", () => {
  assert.throws(() => conversionRate("EUR", "USD", {}), /EUR\/USD, USD\/EUR/);
  close(conversionRate("USD", "JPY", { "USD/JPY": 150 }), 150);
  close(conversionRate("JPY", "USD", { "USD/JPY": 150 }), 1 / 150);
});

test("position size risks the requested amount including costs, rounded down", () => {
  const eurusd = requireInstrument("EUR/USD");
  const size = positionSize({ instrument: eurusd, balance: 10_000, riskPercent: 1, entry: 1.1, stopLoss: 1.098 });
  // 20 pip stop + 0.8 pip costs = 20.8 x $10 = $208, plus $7 commission = $215 per lot.
  close(size.riskPerLot, 215, 1e-6);
  assert.equal(size.lots, 0.46); // $100 / $215 = 0.465 -> 0.46
  assert.ok(size.riskAmount <= 100);
  assert.equal(size.cappedBy, null);
});

test("leverage caps large positions on tight stops", () => {
  const nas = requireInstrument("NAS100");
  // A 2-point stop on a $10k account wants a huge position; 20:1 caps it.
  const size = positionSize({ instrument: nas, balance: 10_000, riskPercent: 2, entry: 20_000, stopLoss: 19_998, costs: { spreadPoints: 0, slippagePoints: 0, commissionPerLotPerSide: 0 } });
  assert.equal(size.cappedBy, "leverage");
  assert.equal(size.lots, 10); // $200,000 buying power / $20,000 per lot
  assert.ok(size.effectiveLeverage <= 20 + 1e-9);
  // A tighter user cap than the instrument's applies too.
  const tighter = positionSize({ instrument: nas, balance: 10_000, riskPercent: 2, entry: 20_000, stopLoss: 19_998, maxLeverage: 5 });
  assert.ok(tighter.effectiveLeverage <= 5 + 1e-9);
});

test("a position below the minimum size is rejected, not rounded up", () => {
  const aapl = requireInstrument("AAPL");
  const size = positionSize({ instrument: aapl, balance: 100, riskPercent: 0.5, entry: 200, stopLoss: 190 });
  assert.equal(size.lots, 0);
  assert.equal(size.rejected, "below_minimum_size");
});

test("financing is signed and scales with notional, rate and nights", () => {
  const us500 = requireInstrument("US500");
  // 1 lot at 5,000 = $5,000 notional; long -7.5% a year for 1 night.
  close(financingAmount({ instrument: us500, direction: "BUY", lots: 1, price: 5000, days: 1 }), (5000 * -0.075) / 365);
  assert.equal(financingAmount({ instrument: us500, direction: "SELL", lots: 1, price: 5000, days: 0 }), 0);
});

// ---------------------------------------------------------------- hours

test("FX is open through the week and shut at the weekend", () => {
  const eurusd = requireInstrument("EUR/USD");
  assert.equal(isMarketOpen(eurusd, new Date("2026-11-25T12:00:00Z")), true); // Wednesday
  assert.equal(isMarketOpen(eurusd, new Date("2026-11-28T12:00:00Z")), false); // Saturday
  // Friday 17:00 New York in winter is 22:00 UTC.
  assert.equal(isMarketOpen(eurusd, new Date("2026-11-27T21:59:00Z")), true);
  assert.equal(isMarketOpen(eurusd, new Date("2026-11-27T22:00:00Z")), false);
  assert.equal(weeklyCloseMinute(eurusd), 4 * 1440 + 17 * 60);
});

test("US stock hours follow New York daylight saving", () => {
  const aapl = requireInstrument("AAPL");
  // 09:30 New York is 13:30 UTC in July and 14:30 UTC in November.
  assert.equal(isMarketOpen(aapl, new Date("2026-07-15T13:35:00Z")), true);
  assert.equal(isMarketOpen(aapl, new Date("2026-11-18T13:35:00Z")), false);
  assert.equal(isMarketOpen(aapl, new Date("2026-11-18T14:35:00Z")), true);
});

test("index CFDs pause for an hour each day", () => {
  const us30 = requireInstrument("US30");
  assert.equal(isMarketOpen(us30, new Date("2026-11-24T22:30:00Z")), false); // 17:30 New York
  assert.equal(isMarketOpen(us30, new Date("2026-11-24T23:30:00Z")), true);
});

test("crypto never closes and has no weekend close", () => {
  const btc = requireInstrument("BTC/USD");
  assert.equal(isMarketOpen(btc, new Date("2026-11-28T12:00:00Z")), true);
  assert.equal(minutesUntilWeeklyClose(btc, new Date()), null);
});

test("minutes until the weekend close counts down to Friday 17:00 New York", () => {
  const eurusd = requireInstrument("EUR/USD");
  assert.equal(minutesUntilWeeklyClose(eurusd, new Date("2026-11-27T21:00:00Z")), 60);
});

test("market status reports when the state next changes, to the minute", () => {
  const status = marketStatus(requireInstrument("AAPL"), new Date("2026-11-18T15:00:00Z"));
  assert.equal(status.open, true);
  assert.equal(status.changesAt?.toISOString(), "2026-11-18T21:00:00.000Z");
});

test("rollovers: FX triples on Wednesday, crypto counts every night", () => {
  // Tuesday 12:00 UTC to Thursday 12:00 UTC crosses Tue (1) and Wed (3) rollovers.
  assert.equal(rolloverDays(Date.parse("2026-11-24T12:00:00Z"), Date.parse("2026-11-26T12:00:00Z"), 3), 4);
  // Friday to Monday in FX: Friday's rollover only (weekend has none).
  assert.equal(rolloverDays(Date.parse("2026-11-27T12:00:00Z"), Date.parse("2026-11-30T12:00:00Z"), 3), 1);
  // The same span in crypto: Fri, Sat, Sun nights.
  assert.equal(rolloverDays(Date.parse("2026-11-27T12:00:00Z"), Date.parse("2026-11-30T12:00:00Z"), null), 3);
  // Closed before the first rollover: nothing charged.
  assert.equal(rolloverDays(Date.parse("2026-11-24T12:00:00Z"), Date.parse("2026-11-24T20:00:00Z"), 3), 0);
});
