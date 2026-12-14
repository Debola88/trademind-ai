import assert from "node:assert/strict";
import test from "node:test";
import { explainTrade } from "../packages/shared/src/strategy-runner/explain-trade.mjs";

const base = { symbol: "EUR/USD", side: "Long", entry: 1.1, stop: 1.098, target: 1.104, current: 1.098, status: "CLOSED", pnl: -100, riskUsd: 100, exitReason: "Stop", openedAt: "2026-12-15T09:00:00Z", closedAt: "2026-12-15T11:00:00Z" };
const texts = (trade) => explainTrade(trade).map((line) => line.text).join(" | ");

test("an open trade has nothing to explain", () => {
  assert.match(texts({ ...base, status: "OPEN", closedAt: null }), /still open/);
});

test("a winner is not explained as a failure", () => {
  assert.match(texts({ ...base, pnl: 200, current: 1.104, exitReason: "Target" }), /made money.*working as tested/);
});

test("a stop-out says the stop was reached, how far it was, and that it is the planned way to lose", () => {
  const out = texts(base);
  assert.match(out, /lost 1\.00R/);
  assert.match(out, /stop, 20\.0 pips/);
  assert.match(out, /part of the plan/);
});

test("a loss bigger than 1R points at slippage or a gap", () => {
  assert.match(texts({ ...base, pnl: -140 }), /more than the 1R planned.*slippage/);
  assert.doesNotMatch(texts(base), /more than the 1R planned/);
});

test("a stop within the hour is called out, a slower one is not", () => {
  assert.match(texts({ ...base, closedAt: "2026-12-15T09:20:00Z" }), /stopped out within 20 minutes/);
  assert.doesNotMatch(texts(base), /stopped out within/);
});

test("an entry near a usual release time is flagged (US morning, winter: 13:30 UTC)", () => {
  assert.match(texts({ ...base, openedAt: "2026-12-15T13:20:00Z", closedAt: "2026-12-15T15:00:00Z" }), /within 30 minutes of the usual time of a major data release/);
  assert.doesNotMatch(texts({ ...base, openedAt: "2026-12-15T10:00:00Z" }), /data release/);
});

test("time stop and weekend close have their own explanations", () => {
  assert.match(texts({ ...base, exitReason: "Time stop" }), /time stop/i);
  assert.match(texts({ ...base, exitReason: "Weekend close" }), /before the weekend/);
});

test("a CFD stop distance is in points", () => {
  assert.match(texts({ ...base, symbol: "US500", entry: 5000, stop: 4990, current: 4990 }), /10\.0 points/);
});
