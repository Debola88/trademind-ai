import assert from "node:assert/strict";
import test from "node:test";
import { forwardTestCostPips, planForwardTestFill } from "../apps/api/src/lib/paper-trade-store.ts";
import { noteServerTime, serverClockOffsetMs, serverNow } from "../apps/web/src/lib/server-clock.ts";

const NOW = Date.parse("2026-11-16T10:07:00.000Z");
const config = { slippagePips: 0.2, commissionPerLotPerSideUsd: 3.5 };
const quoteAt = (bid, ask, ageMs = 5_000) => ({
  bid,
  ask,
  quoteTimestamp: new Date(NOW - ageMs).toISOString(),
});

// A long plan: zone 1.0990 to 1.1000, stop 1.0970, target 1.1060.
const longPlan = {
  symbol: "EUR/USD",
  direction: "BUY",
  entryMin: 1.099,
  entryMax: 1.1,
  stop: 1.097,
  target: 1.106,
  positionRiskUsd: 100,
  config,
  nowMs: NOW,
};
const near = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);

test("the forward test fills from the live quote and charges the quoted spread", () => {
  // Bid 1.09950 / ask 1.09958: mid 1.09954, spread 0.8 pips (not the 0.4 average).
  const fill = planForwardTestFill({ ...longPlan, quote: quoteAt(1.0995, 1.09958) });
  assert.equal(fill.ok, true);
  assert.equal(fill.side, "Long");
  near(fill.marketPrice, 1.09954);
  near(fill.spreadPips, 0.8, 1e-6);
  const expectedCost = forwardTestCostPips("EUR/USD", fill.marketPrice, { ...config, spreadPips: fill.spreadPips });
  near(fill.costPips, expectedCost);
  near(fill.costPips, 0.8 + 0.4 + 0.7, 1e-6); // spread + slippage both sides + commission
  near(fill.entry, fill.marketPrice + fill.costPips * 0.0001);
  // Risking $100 over the distance from entry to stop, at $10 a pip per lot.
  const riskPips = (fill.entry - 1.097) / 0.0001;
  assert.equal(fill.lots, Number((100 / (riskPips * 10)).toFixed(2)));
});

test("a wide spread costs more, and is refused once it eats the reward", () => {
  const tight = planForwardTestFill({ ...longPlan, quote: quoteAt(1.09952, 1.09956) });
  const wide = planForwardTestFill({ ...longPlan, quote: quoteAt(1.0994, 1.09968) });
  assert.equal(tight.ok && wide.ok, true);
  assert.ok(wide.costPips > tight.costPips + 2);
  assert.ok(wide.entry > tight.entry);

  // A plan with exactly 1.6R of room survives a tight spread but not a 6-pip one.
  const thin = { ...longPlan, target: 1.09954 + (1.09954 - 1.097) * 1.6 };
  assert.equal(planForwardTestFill({ ...thin, quote: quoteAt(1.09953, 1.09955) }).ok, false);
  const rollover = planForwardTestFill({ ...longPlan, quote: quoteAt(1.0992, 1.0998) });
  assert.equal(rollover.ok, true, "a wide spread alone does not block a plan with room");
  assert.deepEqual(planForwardTestFill({ ...thin, quote: quoteAt(1.0992, 1.0998) }), {
    ok: false,
    action: "SKIPPED_REWARD_TOO_SMALL",
  });
});

test("no fresh quote means no trade, never a fill at an old candle close", () => {
  const skipped = { ok: false, action: "SKIPPED_NO_QUOTE" };
  assert.deepEqual(planForwardTestFill({ ...longPlan, quote: null }), skipped);
  assert.deepEqual(planForwardTestFill({ ...longPlan, quote: quoteAt(1.0995, 1.09958, 61_000) }), skipped);
  assert.deepEqual(planForwardTestFill({ ...longPlan, quote: quoteAt(1.0995, 1.09958, -5_000) }), skipped, "a quote from the future");
  assert.deepEqual(planForwardTestFill({ ...longPlan, quote: quoteAt(1.0996, 1.0995) }), skipped, "ask below bid");
  assert.deepEqual(planForwardTestFill({ ...longPlan, quote: quoteAt(Number.NaN, 1.0995) }), skipped);
});

test("a price that has left the entry zone is not chased", () => {
  const left = { ok: false, action: "SKIPPED_PRICE_LEFT_ZONE" };
  assert.deepEqual(planForwardTestFill({ ...longPlan, quote: quoteAt(1.1004, 1.10048) }), left);
  assert.deepEqual(planForwardTestFill({ ...longPlan, quote: quoteAt(1.0985, 1.09858) }), left);
});

test("shorts mirror longs, and yen pairs use their own pip size", () => {
  const short = planForwardTestFill({
    ...longPlan,
    direction: "SELL",
    entryMin: 1.1,
    entryMax: 1.101,
    stop: 1.103,
    target: 1.094,
    quote: quoteAt(1.10046, 1.10054),
  });
  assert.equal(short.ok, true);
  assert.equal(short.side, "Short");
  near(short.entry, short.marketPrice - short.costPips * 0.0001);
  assert.ok(short.entry < short.marketPrice);

  const yen = planForwardTestFill({
    ...longPlan,
    symbol: "USD/JPY",
    entryMin: 154.9,
    entryMax: 155,
    stop: 154.7,
    target: 155.6,
    quote: quoteAt(154.95, 154.958),
  });
  assert.equal(yen.ok, true);
  near(yen.spreadPips, 0.8, 1e-6);
  near(yen.entry, yen.marketPrice + yen.costPips * 0.01);
});

test("levels on the wrong side of the live price are refused, even if costs would hide it", () => {
  // A short whose stop (1.1004) is BELOW the live mid (1.1005). After costs
  // the entry drops to about 1.1003, so the stop looks like it is above the
  // entry; it must still be refused.
  const short = { ...longPlan, direction: "SELL", entryMin: 1.1, entryMax: 1.101, target: 1.094 };
  const invalid = { ok: false, action: "SKIPPED_LEVELS_INVALID" };
  assert.deepEqual(planForwardTestFill({ ...short, stop: 1.1004, quote: quoteAt(1.10046, 1.10054) }), invalid);
  // A long whose target is already below the live price.
  assert.deepEqual(planForwardTestFill({ ...longPlan, target: 1.0994, quote: quoteAt(1.0995, 1.09958) }), invalid);
});

test("a target closer than the costs is refused as too costly", () => {
  // The target is 1 pip above the live price; costs are about 1.9 pips.
  const result = planForwardTestFill({ ...longPlan, target: 1.09964, quote: quoteAt(1.0995, 1.09958) });
  assert.deepEqual(result, { ok: false, action: "SKIPPED_COST_TOO_HIGH" });
});

test("the browser follows the server clock when the device clock is wrong", () => {
  const device = Date.parse("2026-11-16T10:00:00.000Z");
  // Device is 7 minutes slow.
  noteServerTime("2026-11-16T10:07:00.000Z", device);
  assert.equal(serverClockOffsetMs(), 7 * 60_000);
  assert.equal(serverNow(device), Date.parse("2026-11-16T10:07:00.000Z"));
  assert.equal(serverNow(device + 5_000), Date.parse("2026-11-16T10:07:05.000Z"));

  // Device is an hour fast.
  noteServerTime("2026-11-16T09:00:00.000Z", device);
  assert.equal(serverNow(device), Date.parse("2026-11-16T09:00:00.000Z"));

  // A sub-two-second difference is network delay, not a wrong clock.
  noteServerTime("2026-11-16T09:59:59.200Z", device);
  assert.equal(serverClockOffsetMs(), 0);
  assert.equal(serverNow(device), device);

  // Bad values leave the last good reading alone.
  noteServerTime("2026-11-16T10:07:00.000Z", device);
  noteServerTime(undefined, device);
  noteServerTime("not a date", device);
  noteServerTime("2026-11-16T10:07:00.000Z", Number.NaN);
  assert.equal(serverClockOffsetMs(), 7 * 60_000);
  noteServerTime(new Date(device).toISOString(), device);
  assert.equal(serverClockOffsetMs(), 0);
});
