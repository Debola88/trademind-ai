// The exit rules for an open trade, evaluated one candle at a time. Shared by
// the backtest engine and the live strategy runner, so a live or paper trade
// is closed by exactly the same rules, in the same order, as in a backtest.
//
// Priority within a candle:
//   1. Stop    (a candle opening beyond the stop fills at its open)
//   2. Target  (likewise; if both are touched the stop is assumed first)
//   3. Rule exit, at the candle close
//   4. Time stop, at the candle close
//   5. Weekend close, at the candle close (when the strategy asks for it)

/**
 * @param {{
 *   trade: { direction: "BUY" | "SELL", stopLoss: number, takeProfit: number | null },
 *   candle: { open: number, high: number, low: number, close: number },
 *   heldCandles: number,
 *   ruleExit: boolean,
 *   timeStopCandles: number | null,
 *   weekendClose: boolean,
 * }} input
 * @returns {{ reason: "Stop" | "Target" | "Rule exit" | "Time stop" | "Weekend close", price: number } | null}
 */
export function exitForCandle({ trade, candle, heldCandles, ruleExit, timeStopCandles, weekendClose }) {
  const isLong = trade.direction === "BUY";
  const hasTarget = trade.takeProfit !== null && trade.takeProfit !== undefined;
  const stopGapped = isLong ? candle.open <= trade.stopLoss : candle.open >= trade.stopLoss;
  const stopTouched = stopGapped || (isLong ? candle.low <= trade.stopLoss : candle.high >= trade.stopLoss);
  if (stopTouched) return { reason: "Stop", price: stopGapped ? candle.open : trade.stopLoss };

  if (hasTarget) {
    const targetGapped = isLong ? candle.open >= trade.takeProfit : candle.open <= trade.takeProfit;
    const targetTouched = targetGapped || (isLong ? candle.high >= trade.takeProfit : candle.low <= trade.takeProfit);
    if (targetTouched) return { reason: "Target", price: targetGapped ? candle.open : trade.takeProfit };
  }

  if (ruleExit) return { reason: "Rule exit", price: candle.close };
  if (timeStopCandles !== null && heldCandles >= timeStopCandles) return { reason: "Time stop", price: candle.close };
  if (weekendClose) return { reason: "Weekend close", price: candle.close };
  return null;
}
