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
//   - Optional overnight financing (CFDs and FX swaps) at each 17:00 New York
//     rollover, using the instrument's annual rates.
//   - Optional weekend rule: trades are closed on the last candle before the
//     market's weekend close and none are opened into it.
//
// Rule exits, time stops and weekend closes happen at the candle close.
//
// Money is in USD. For instruments quoted in another currency (GER40 in EUR,
// UK100 in GBP) pass `conversionRates` or `conversionRatesAt(ms)`; FX pairs
// convert with their own price.
import { getInstrument } from "../instruments/registry.mjs";
import { financingAmount, pointValuePerLot } from "../instruments/sizing.mjs";
import { minutesUntilWeeklyClose, rolloverDays } from "../instruments/trading-hours.mjs";
import { compileStrategy, defaultPipSize } from "../strategy-dsl/interpreter.mjs";
import { exitForCandle } from "./trade-exit.mjs";

const DAY_MS = 24 * 60 * 60 * 1000;

/** USD value of one point on one lot. Unknown symbols keep the original FX formula. */
function pointValueUsd(instrument, symbol, price, pip, rates) {
  if (instrument) return pointValuePerLot(instrument, price, "USD", rates);
  return symbol.endsWith("JPY") ? (100_000 * pip) / price : 100_000 * pip;
}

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
  marketCandles = {},
  prepared: preparedInput,
  startingBalance = 10_000,
  spreadPips = 0,
  slippagePips = 0,
  commissionPerLotPerSideUsd = 0,
  startMs = Number.NEGATIVE_INFINITY,
  endMs = Number.POSITIVE_INFINITY,
  includeEquityCurve = false,
  chargeFinancing = false,
  conversionRates,
  conversionRatesAt,
}) {
  assertCosts({ startingBalance, spreadPips, slippagePips, commissionPerLotPerSideUsd });
  const instrument = getInstrument(symbol);
  const pip = defaultPipSize(symbol);
  const ratesAt = (ms) => conversionRatesAt?.(ms) ?? conversionRates ?? {};
  const entryMinutes = compiled.entryMs / 60_000;
  /** True when the candle starting at `time` is the last one before the weekend close. */
  const lastBeforeWeekend = (time) => {
    if (!instrument) return false;
    const minutes = minutesUntilWeeklyClose(instrument, new Date(Date.parse(time) + compiled.entryMs));
    return minutes !== null && minutes < entryMinutes;
  };
  const prepared =
    preparedInput ?? compiled.prepare({ entryCandles, dailyCandles, pipSize: pip, marketCandles });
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

  /** Financing owed from entry to the end of `candle` (signed; negative is a charge). */
  function financingTo(trade, candle) {
    if (!active?.financingPerDay) return 0;
    const days = rolloverDays(Date.parse(trade.entryTime), Date.parse(candle.time) + compiled.entryMs, instrument.financing.tripleDay);
    return active.financingPerDay * days;
  }

  function pnlFor(trade, exit, riskAmount, pipValue, candle) {
    const isLong = trade.direction === "BUY";
    const gross = (isLong ? exit - trade.entry : trade.entry - exit) * (pipValue / pip) * trade.lots;
    const financing = candle ? financingTo(trade, candle) : trade.financingUsd;
    return gross - transactionCostPips * pipValue * trade.lots - trade.commissionUsd + financing;
  }

  function close(trade, exit, reason, candle, riskAmount, pipValue) {
    trade.financingUsd = financingTo(trade, candle);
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
      const exit = exitForCandle({
        trade,
        candle,
        heldCandles: index - active.entryIndex + 1,
        ruleExit: prepared.exit(index, trade.direction),
        timeStopCandles: prepared.timeStopCandles,
        weekendClose: prepared.avoidWeekendHold && lastBeforeWeekend(candle.time),
      });

      if (exit) {
        close(trade, exit.price, exit.reason, candle, riskAmount, pipValue);
        active = null;
      } else {
        trade.exit = candle.close;
        trade.financingUsd = financingTo(trade, candle);
        trade.netR = pnlFor(trade, candle.close, riskAmount, pipValue) / riskAmount;
        equity = balance + pnlFor(trade, candle.close, riskAmount, pipValue);
      }
    } else if (index > firstIndex) {
      const blocked =
        prepared.maxDailyLosses !== null &&
        (lossesByDay.get(dayKey(candle)) ?? 0) >= prepared.maxDailyLosses;
      const intoWeekend = prepared.avoidWeekendHold && lastBeforeWeekend(candle.time);
      const signal = blocked || intoWeekend ? null : prepared.entry(index - 1);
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
          const rates = ratesAt(Date.parse(candle.time));
          const pipValue = pointValueUsd(instrument, symbol, entry, pip, rates);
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
            financingUsd: 0,
            result: "Open",
            exitReason: null,
            exitTime: null,
            exit: entry,
            pnl: 0,
            netR: 0,
          };
          trades.push(trade);
          const financingPerDay =
            chargeFinancing && instrument
              ? financingAmount({ instrument, direction: signal.direction, lots, price: entry, days: 1, rates })
              : 0;
          active = { trade, riskAmount, pipValue, entryIndex: index, financingPerDay };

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
    // Signed: negative means financing was paid overall.
    financingUsd: trades.reduce((sum, trade) => sum + trade.financingUsd, 0),
    firstCandleTime: candles[firstIndex]?.time ?? null,
    lastCandleTime: candles[lastIndex]?.time ?? null,
    equityCurve,
  };
}

/** Convenience wrapper: compile a definition and run it in one call. */
export function backtestDefinition(definition, options) {
  return runStrategyBacktest({ compiled: compileStrategy(definition), ...options });
}
