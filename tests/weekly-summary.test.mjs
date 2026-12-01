import assert from "node:assert/strict";
import test from "node:test";
import { lastFullWeek, signedAmount, summarise } from "../apps/api/src/lib/mail/weekly-summary.ts";

test("the summary covers the last full Monday-to-Monday week in UTC", () => {
  const { start, end } = lastFullWeek(new Date("2026-11-28T15:00:00Z")); // a Saturday
  assert.equal(start.toISOString(), "2026-11-16T00:00:00.000Z");
  assert.equal(end.toISOString(), "2026-11-23T00:00:00.000Z");
  assert.equal(lastFullWeek(new Date("2026-11-23T00:30:00Z")).end.toISOString(), "2026-11-23T00:00:00.000Z");
});

test("amounts always carry a sign, and totals never mix currencies", () => {
  assert.equal(signedAmount(210, "USD"), "+$210.00");
  assert.equal(signedAmount(-95.4, "EUR"), "−€95.40");
  const summary = summarise([
    { userId: "u", deploymentId: "a", name: "Pullback", currency: "USD", trades: 3, pnl: 120 },
    { userId: "u", deploymentId: "b", name: "Gold", currency: "USD", trades: 1, pnl: -20 },
    { userId: "u", deploymentId: "b", name: "Gold", currency: "EUR", trades: 2, pnl: 15 },
  ]);
  assert.equal(summary.totals.trades, 6);
  assert.equal(summary.totals.pnl, "+$100.00 · +€15.00");
});
