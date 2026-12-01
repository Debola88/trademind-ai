// Running a strategy on live candles: the same compiled strategy, the same
// interpreter and the same exit rules as the backtest engine, applied to the
// most recent closed candle instead of a historical range.
//
// Pure functions. The server's runner (apps/api/src/lib/strategy-runner)
// supplies candles, quotes and storage.
//
// Costs follow the engine: spread, slippage on both sides and commission are
// all charged on entry, so a paper trade's result is directly comparable with
// the backtest that justified it.

import { exitForCandle } from "../backtest/trade-exit.mjs";
import { positionSize, pointValuePerLot, financingAmount } from "../instruments/sizing.mjs";
import { minutesUntilWeeklyClose, rolloverDays } from "../instruments/trading-hours.mjs";

const timeOf = (candle) => Date.parse(candle.time);

/** Index of the newest candle that had fully closed by `nowMs`, or -1. */
export function lastClosedIndex(candles, entryMs, nowMs) {
  for (let index = candles.length - 1; index >= 0; index -= 1) {
    if (timeOf(candles[index]) + entryMs <= nowMs) return index;
  }
  return -1;
}

/**
 * The strategy's decision on the newest closed candle. `fresh` is false when
 * that candle closed more than one candle ago (the job ran late or data is
 * behind): such a signal is recorded but never acted on.
 */
export function evaluateLatestSignal({ prepared, entryMs, nowMs }) {
  const index = lastClosedIndex(prepared.entryCandles, entryMs, nowMs);
  if (index < 0) return { index, signal: null, fresh: false, closedAtMs: null };
  const closedAtMs = timeOf(prepared.entryCandles[index]) + entryMs;
  return { index, signal: prepared.entry(index), fresh: nowMs - closedAtMs < entryMs, closedAtMs };
}

/** True when the candle starting at `time` is the last one before the market's weekend close. */
export function isLastCandleBeforeWeekend(instrument, time, entryMs) {
  const minutes = minutesUntilWeeklyClose(instrument, new Date(Date.parse(time) + entryMs));
  return minutes !== null && minutes < entryMs / 60_000;
}

/**
 * Decides whether and how to open a paper trade for a signal at the current
 * quote. Fills at the mid price plus the round-trip costs (quoted spread and
 * slippage on both sides), then re-checks the strategy's levels against that
 * real entry, as the backtest does with the next candle's open.
 */
export function planPaperEntry({ instrument, signal, quote, balance, riskPercent, minRewardRisk, rates = {}, maxLeverage }) {
  const isLong = signal.direction === "BUY";
  if (!(quote.bid > 0) || !(quote.ask >= quote.bid)) return { ok: false, reason: "No usable live price." };
  const mid = (quote.bid + quote.ask) / 2;
  const spreadPoints = (quote.ask - quote.bid) / instrument.pipSize;
  const costPoints = spreadPoints + instrument.defaultCosts.slippagePoints * 2;
  const entry = mid + (isLong ? 1 : -1) * costPoints * instrument.pipSize;

  const { stopLoss, takeProfit } = signal;
  const levelsValid = isLong
    ? stopLoss < entry && (takeProfit === null || takeProfit > entry)
    : stopLoss > entry && (takeProfit === null || takeProfit < entry);
  if (!levelsValid) return { ok: false, reason: "Price has already moved past the strategy's levels." };
  const risk = Math.abs(entry - stopLoss);
  const rewardRisk = takeProfit === null ? null : Math.abs(takeProfit - entry) / risk;
  if (minRewardRisk !== undefined && rewardRisk !== null && rewardRisk < minRewardRisk) {
    return { ok: false, reason: `Reward to risk at the live price is ${rewardRisk.toFixed(2)}R, below the strategy's ${minRewardRisk}R minimum.` };
  }

  // Costs are already inside `entry`; only commission remains to size for.
  const size = positionSize({
    instrument,
    balance,
    riskPercent,
    entry,
    stopLoss,
    rates,
    costs: { spreadPoints: 0, slippagePoints: 0, commissionPerLotPerSide: instrument.defaultCosts.commissionPerLotPerSide },
    maxLeverage: maxLeverage ?? instrument.maxLeverageRetail,
  });
  if (size.lots === 0) {
    const reason = size.rejected === "below_minimum_size"
      ? `The position for ${riskPercent}% risk is below the smallest size (${instrument.minLots} lots).`
      : "The position would exceed the leverage limit.";
    return { ok: false, reason };
  }
  return {
    ok: true,
    side: isLong ? "Long" : "Short",
    direction: signal.direction,
    entry,
    mid,
    spreadPoints,
    costPoints,
    lots: size.lots,
    riskUsd: size.riskAmount,
    rewardRisk,
    commissionUsd: instrument.defaultCosts.commissionPerLotPerSide * 2 * size.lots,
  };
}

/**
 * Applies the strategy's exit rules to every closed candle after `fromIndex`
 * (the last candle already processed for this trade). Returns the exit, or the
 * latest mark when the trade stays open.
 */
export function walkOpenTrade({ trade, prepared, instrument, entryMs, entryIndex, fromIndex, toIndex }) {
  let lastIndex = fromIndex;
  for (let index = Math.max(fromIndex + 1, entryIndex); index <= toIndex; index += 1) {
    const candle = prepared.entryCandles[index];
    const exit = exitForCandle({
      trade,
      candle,
      heldCandles: index - entryIndex + 1,
      ruleExit: prepared.exit(index, trade.direction),
      timeStopCandles: prepared.timeStopCandles,
      weekendClose: prepared.avoidWeekendHold && isLastCandleBeforeWeekend(instrument, candle.time, entryMs),
    });
    lastIndex = index;
    if (exit) return { closed: { ...exit, index, time: candle.time, closedAtMs: timeOf(candle) + entryMs }, lastIndex };
  }
  const mark = lastIndex >= 0 && lastIndex >= entryIndex ? prepared.entryCandles[lastIndex].close : null;
  return { closed: null, lastIndex, mark };
}

/** Profit or loss in USD at `price`, with commission and financing to `untilMs`. */
export function paperTradePnl({ instrument, trade, price, untilMs, rates = {} }) {
  const direction = trade.direction === "BUY" ? 1 : -1;
  const points = ((price - trade.entry) / instrument.pipSize) * direction;
  const gross = points * pointValuePerLot(instrument, trade.entry, "USD", rates) * trade.lots;
  const days = rolloverDays(trade.openedAtMs, untilMs, instrument.financing.tripleDay);
  const financing = financingAmount({ instrument, direction: trade.direction, lots: trade.lots, price: trade.entry, days, rates });
  return { pnl: gross - trade.commissionUsd + financing, financing };
}
