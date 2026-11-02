// Generic bar-by-bar backtest engine for compiled strategy definitions.
//
// Fill rules (the same as the earlier hand-coded engine):
//   - A signal is read from the candle that just closed; the trade fills at the
//     next candle's open.
//   - Stops and targets use the candle's high/low. If both are touched in one
//     candle, the stop is assumed to hit first.
//   - A candle that opens beyond the stop (or target) fills at its open.
//   - Costs: spread + slippage on both sides, plus commission per lot per side.
//   - Position size risks `riskPercent` of the balance, one trade at a time.
//
// Rule exits and time stops close at the candle close.
import { compileStrategy, defaultPipSize } from "../strategy-dsl/interpreter.mjs";

const DAY_MS = 24 * 60 * 60 * 1000;

const pipValueUsdPerLot = (symbol, price, pip) =>
  symbol.endsWith("JPY") ? (100_000 * pip) / price : 100_000 * pip;

const timeOf = (candle) => Date.parse(candle.time);

function assertCosts({ startingBalance, spreadPips, slippagePips, commissionPerLotPerSideUsd }) {
  const values = [startingBalance, spreadPips, slippagePips, commissionPerLotPerSideUsd];
  if (values.some((value) => !Number.isFinite(value) || value < 0) || startingBalance <= 0) {
    throw new Error("Backtest balance and trading costs must be valid non-negative numbers.");
  }
}

/**
 * Runs one strategy over a stretch of candles.
 *
 * Pass `prepared` (from compiled.prepare) to reuse the computed series across
 * several windows; indicators are causal, so a window is just an index range.
 * Trades still open when the window ends are marked to the last close and
 * reported with result "Open".
 */
export function runStrategyBacktest({
  compiled,
  symbol,
  entryCandles,
  dailyCandles = [],
  prepared: preparedInput,
  startingBalance = 10_000,
  spreadPips = 0,
  slippagePips = 0,
  commissionPerLotPerSideUsd = 0,
  startMs = Number.NEGATIVE_INFINITY,
  endMs = Number.POSITIVE_INFINITY,
  includeEquityCurve = false,
}) {
  assertCosts({ startingBalance, spreadPips, slippagePips, commissionPerLotPerSideUsd });
  const pip = defaultPipSize(symbol);
  const prepared =
    preparedInput ?? compiled.prepare({ entryCandles, dailyCandles, pipSize: pip });
  const candles = prepared.entryCandles;
  const transactionCostPips = spreadPips + slippagePips * 2;
  const minRewardRisk = compiled.definition.filters.minRewardRisk;

  let firstIndex = candles.findIndex((candle) => timeOf(candle) >= startMs);
  if (firstIndex === -1) firstIndex = candles.length;
  let lastIndex = candles.length - 1;
  while (lastIndex >= firstIndex && timeOf(candles[lastIndex]) >= endMs) lastIndex -= 1;

  const trades = [];
  const equityCurve = [];
  let balance = startingBalance;
  let peak = startingBalance;
  let maxDrawdownPct = 0;
  let active = null;
  const lossesByDay = new Map();
  const dayKey = (candle) => Math.floor(timeOf(candle) / DAY_MS);

  function pnlFor(trade, exit, riskAmount, pipValue) {
    const isLong = trade.direction === "BUY";
    const gross = (isLong ? exit - trade.entry : trade.entry - exit) * (pipValue / pip) * trade.lots;
    return gross - transactionCostPips * pipValue * trade.lots - trade.commissionUsd;
  }

  function close(trade, exit, reason, candle, riskAmount, pipValue) {
    const pnl = pnlFor(trade, exit, riskAmount, pipValue);
    trade.result = "Closed";
    trade.exitReason = reason;
    trade.exit = exit;
    trade.exitTime = candle.time;
    trade.pnl = pnl;
    trade.netR = pnl / riskAmount;
    balance += pnl;
    if (pnl < 0) {
      const key = dayKey(candle);
      lossesByDay.set(key, (lossesByDay.get(key) ?? 0) + 1);
    }
  }

  for (let index = firstIndex; index <= lastIndex; index += 1) {
    const candle = candles[index];
    let equity = balance;

    if (active) {
      const { trade, riskAmount, pipValue } = active;
      const isLong = trade.direction === "BUY";
      const hasTarget = trade.takeProfit !== null;
      const stopGapped = isLong ? candle.open <= trade.stopLoss : candle.open >= trade.stopLoss;
      const targetGapped = hasTarget && (isLong ? candle.open >= trade.takeProfit : candle.open <= trade.takeProfit);
      const stopTouched = stopGapped || (isLong ? candle.low <= trade.stopLoss : candle.high >= trade.stopLoss);
      const targetTouched = hasTarget && (targetGapped || (isLong ? candle.high >= trade.takeProfit : candle.low <= trade.takeProfit));
      const held = index - active.entryIndex + 1;
      const timeStopped = prepared.timeStopCandles !== null && held >= prepared.timeStopCandles;

      if (stopTouched) {
        close(trade, stopGapped ? candle.open : trade.stopLoss, "Stop", candle, riskAmount, pipValue);
        active = null;
      } else if (targetTouched) {
        close(trade, targetGapped ? candle.open : trade.takeProfit, "Target", candle, riskAmount, pipValue);
        active = null;
      } else if (prepared.exit(index, trade.direction)) {
        close(trade, candle.close, "Rule exit", candle, riskAmount, pipValue);
        active = null;
      } else if (timeStopped) {
        close(trade, candle.close, "Time stop", candle, riskAmount, pipValue);
        active = null;
      } else {
        trade.exit = candle.close;
        trade.netR = pnlFor(trade, candle.close, riskAmount, pipValue) / riskAmount;
        equity = balance + pnlFor(trade, candle.close, riskAmount, pipValue);
      }
    } else if (index > firstIndex) {
      const blocked =
        prepared.maxDailyLosses !== null &&
        (lossesByDay.get(dayKey(candle)) ?? 0) >= prepared.maxDailyLosses;
      const signal = blocked ? null : prepared.entry(index - 1);
      if (signal) {
        const isLong = signal.direction === "BUY";
        const entry = candle.open;
        const stop = signal.stopLoss;
        const target = signal.takeProfit;
        const validLevels = isLong
          ? stop < entry && (target === null || target > entry)
          : stop > entry && (target === null || target < entry);
        const risk = Math.abs(entry - stop);
        const realRewardRisk = target === null ? null : Math.abs(target - entry) / risk;
        const meetsReward =
          minRewardRisk === undefined || realRewardRisk === null || realRewardRisk >= minRewardRisk;

        if (validLevels && meetsReward && risk > 0) {
          const riskPips = risk / pip;
          const pipValue = pipValueUsdPerLot(symbol, entry, pip);
          const riskAmount = balance * (prepared.riskPercent / 100);
          const lots =
            riskAmount /
            (riskPips * pipValue + transactionCostPips * pipValue + commissionPerLotPerSideUsd * 2);
          const trade = {
            symbol,
            direction: signal.direction,
            signalTime: signal.signalTime,
            entryTime: candle.time,
            entry,
            stopLoss: stop,
            takeProfit: target,
            lots,
            commissionUsd: commissionPerLotPerSideUsd * 2 * lots,
            result: "Open",
            exitReason: null,
            exitTime: null,
            exit: entry,
            pnl: 0,
            netR: 0,
          };
          trades.push(trade);
          active = { trade, riskAmount, pipValue, entryIndex: index };

          const stopHit = isLong ? candle.low <= stop : candle.high >= stop;
          const targetHit = target !== null && (isLong ? candle.high >= target : candle.low <= target);
          if (stopHit || targetHit) {
            // Stop first when both are touched inside the entry candle.
            close(trade, stopHit ? stop : target, stopHit ? "Stop" : "Target", candle, riskAmount, pipValue);
            active = null;
          } else {
            trade.exit = candle.close;
            trade.netR = pnlFor(trade, candle.close, riskAmount, pipValue) / riskAmount;
            equity = balance + pnlFor(trade, candle.close, riskAmount, pipValue);
          }
        }
      }
    }

    peak = Math.max(peak, equity);
    maxDrawdownPct = Math.max(maxDrawdownPct, peak > 0 ? ((peak - equity) / peak) * 100 : 0);
    if (includeEquityCurve) equityCurve.push({ time: candle.time, value: equity });
  }

  const closed = trades.filter((trade) => trade.result === "Closed");
  const grossProfit = closed.filter((trade) => trade.pnl > 0).reduce((sum, trade) => sum + trade.pnl, 0);
  const grossLoss = Math.abs(closed.filter((trade) => trade.pnl < 0).reduce((sum, trade) => sum + trade.pnl, 0));
  const openTrade = trades.find((trade) => trade.result === "Open");
  const endingEquity = openTrade && active
    ? balance + pnlFor(openTrade, openTrade.exit, active.riskAmount, active.pipValue)
    : balance;

  return {
    symbol,
    trades,
    totalTrades: trades.length,
    closedTrades: closed.length,
    winRatePct: closed.length === 0 ? 0 : (closed.filter((trade) => trade.pnl > 0).length / closed.length) * 100,
    avgR: closed.length === 0 ? 0 : closed.reduce((sum, trade) => sum + trade.netR, 0) / closed.length,
    profitFactor: grossLoss === 0 ? (grossProfit > 0 ? null : 0) : grossProfit / grossLoss,
    totalReturnPct: ((endingEquity - startingBalance) / startingBalance) * 100,
    maxDrawdownPct,
    startingBalance,
    endingBalance: balance,
    endingEquity,
    commissionPaidUsd: trades.reduce((sum, trade) => sum + trade.commissionUsd, 0),
    firstCandleTime: candles[firstIndex]?.time ?? null,
    lastCandleTime: candles[lastIndex]?.time ?? null,
    equityCurve,
  };
}

/** Convenience wrapper: compile a definition and run it in one call. */
export function backtestDefinition(definition, options) {
  return runStrategyBacktest({ compiled: compileStrategy(definition), ...options });
}
