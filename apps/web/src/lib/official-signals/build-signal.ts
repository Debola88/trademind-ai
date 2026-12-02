// Builds one official-strategy signal (Trend Pullback or Trend Trading) for
// one pair from its stored candles: the setup, its entry window, how fresh the
// data is, the rule score, and the request an AI review would need.
//
// Pure: the caller loads the candles and supplies the server clock.

import type { AiSignalRequest } from "@trademind/shared/ai-signal-analysis";
import { getInstrument } from "@trademind/shared/instruments/registry";
import { buildTrendPullbackSignal } from "@trademind/shared/strategy/trend-pullback";
import { buildTrendTradingSignal } from "@trademind/shared/strategy/trend-trading";
import { evaluateTradePlanWindow, filterClosedCandles, type TradePlanWindowStatus } from "@trademind/shared/trade-plan-window";
import type { MarketCandle, MarketDataResponse, Signal } from "@trademind/shared/trademind-types";
import { calculateTechnicalIndicators, evaluateSignalRuleScore } from "@/lib/technical-signals";

export type OfficialStrategyMode = "trend-pullback" | "trend-trading";

export type OfficialSignalInput = {
  pair: string;
  /** False while the market is closed (default open). */
  marketOpen?: boolean;
  strategyMode: OfficialStrategyMode;
  maxStopAtrByTimeframe: { H1: number; H4: number };
  /** Candles as stored, including any still-forming candle (filtered here). */
  candles: { hourly: MarketCandle[]; fourHour: MarketCandle[]; daily: MarketCandle[]; monitoring: MarketCandle[] };
  /** The market responses the candles came from, for their freshness. */
  feeds: { hourly?: MarketDataResponse; fourHour?: MarketDataResponse; daily?: MarketDataResponse; monitoring?: MarketDataResponse };
  /** The server clock: it decides which candles have closed and whether the plan is in its window. */
  nowMs: number;
};

/** The signal for one pair, or null when none of its candles loaded. */
export function buildOfficialSignal({ pair, marketOpen = true, strategyMode, maxStopAtrByTimeframe, candles, feeds, nowMs }: OfficialSignalInput): { signal: Signal; request: AiSignalRequest } | null {
  const daily: MarketCandle[] = candles.daily;
  const hourly = filterClosedCandles(
    candles.hourly,
    60 * 60 * 1000,
    nowMs,
  );
  const completedFourHour = filterClosedCandles(
    candles.fourHour,
    4 * 60 * 60 * 1000,
    nowMs,
  );
  const completedDaily = filterClosedCandles(
    daily,
    24 * 60 * 60 * 1000,
    nowMs,
  );
  const completedMonitoringCandles = filterClosedCandles(
    candles.monitoring,
    15 * 60 * 1000,
    nowMs,
  );
  if (hourly.length === 0 && completedFourHour.length === 0 && daily.length === 0) {
    return null;
  }

  const strategyOptions = {
    symbol: pair,
    dailyCandles: completedDaily,
    h4Candles: completedFourHour,
    h1Candles: hourly,
    generatedAt: new Date(nowMs).toISOString(),
    maxStopAtrByTimeframe,
  };
  const strategyName: Signal["strategyName"] = strategyMode === "trend-trading"
    ? "Trend Trading"
    : "Trend Pullback";
  const trendSignal = strategyMode === "trend-trading"
    ? buildTrendTradingSignal(strategyOptions)
    : buildTrendPullbackSignal({
        ...strategyOptions,
        accountRiskPercent: 1,
      });
  if (typeof trendSignal.reason !== "string") {
    throw new Error(`${strategyName} returned no explanation for ${pair}.`);
  }

  const entryCandles = trendSignal.entryTimeframe === "H4"
    ? completedFourHour
    : hourly;
  const entryDataTimeframe = trendSignal.entryTimeframe === "H4"
    ? "4h"
    : "1h";
  const dailyFeed = feeds.daily;
  const entryFeed = entryDataTimeframe === "4h" ? feeds.fourHour : feeds.hourly;
  const monitoringFeed = feeds.monitoring;
  const latestStoredPriceCandle = completedMonitoringCandles.at(-1) ?? null;
  const monitorCloseAt = latestStoredPriceCandle
    ? Date.parse(latestStoredPriceCandle.time) + 15 * 60 * 1000
    : null;
  const monitorCloseAgeMs = monitorCloseAt == null
    ? null
    : nowMs - monitorCloseAt;
  // A closed market suggests nothing new, however fresh its last candles.
  const strategyFeedsFresh =
    marketOpen &&
    dailyFeed?.freshness.status === "FRESH" &&
    entryFeed?.freshness.status === "FRESH";
  const monitoringFeedFresh =
    monitoringFeed?.freshness.status === "FRESH" &&
    monitorCloseAgeMs !== null &&
    monitorCloseAgeMs >= 0 &&
    monitorCloseAgeMs <= 20 * 60 * 1000;
  const freshnessReason = !marketOpen
    ? "The market is closed, so no new trade is suggested until it reopens."
    : !dailyFeed || dailyFeed.freshness.status !== "FRESH"
    ? "Daily prices are out of date, so no new trade is suggested."
    : !entryFeed || entryFeed.freshness.status !== "FRESH"
      ? `${entryDataTimeframe.toUpperCase()} prices are out of date, so no new trade is suggested.`
      : "Daily trend and entry timeframe data are fresh.";
  const dataFreshness: NonNullable<Signal["dataFreshness"]> = {
    status: strategyFeedsFresh ? "FRESH" : "STALE",
    reason: freshnessReason,
    dailyFetchedAt: dailyFeed?.fetchedAt ?? null,
    entryFetchedAt: entryFeed?.fetchedAt ?? null,
    monitoringFetchedAt: monitoringFeed?.fetchedAt ?? null,
    latestDailyCandleAt: dailyFeed?.latestCandleAt ?? null,
    latestDailyCandleCloseAt: dailyFeed?.latestClosedCandleCloseAt ?? null,
    latestEntryCandleAt: entryFeed?.latestCandleAt ?? null,
    latestEntryCandleCloseAt: entryFeed?.latestClosedCandleCloseAt ?? null,
    latestMonitoringCandleAt: monitoringFeed?.latestCandleAt ?? null,
    latestMonitoringCandleCloseAt: monitoringFeed?.latestClosedCandleCloseAt ?? null,
    storedPrice: latestStoredPriceCandle?.close ?? null,
    storedPriceAt: monitorCloseAt == null
      ? null
      : new Date(monitorCloseAt).toISOString(),
  };
  const direction: Signal["direction"] = strategyFeedsFresh
    ? trendSignal.direction
    : "WAIT";
  const indicatorSet = entryCandles.length >= 60
    ? calculateTechnicalIndicators(entryCandles)
    : { ema20: 0, ema50: 0, rsi14: 50, atr14: 0 };
  const entryDurationMs = trendSignal.entryTimeframe === "H4"
    ? 4 * 60 * 60 * 1000
    : 60 * 60 * 1000;
  const lastCompletedEntryCandle = trendSignal.entryTimeframe === "H4"
    ? completedFourHour.at(-1)
    : hourly.at(-1);
  const validFromMs = lastCompletedEntryCandle
    ? Date.parse(lastCompletedEntryCandle.time) + entryDurationMs
    : null;
  const validUntilMs = validFromMs == null
    ? null
    : validFromMs + entryDurationMs;
  const planDirection = direction === "BUY" || direction === "SELL"
    ? direction
    : null;
  const windowEvaluation = planDirection != null &&
      trendSignal.entryMin != null &&
      trendSignal.entryMax != null &&
      trendSignal.stopLoss != null &&
      trendSignal.takeProfit != null &&
      validFromMs != null &&
      validUntilMs != null
    ? evaluateTradePlanWindow({
        direction: planDirection,
        entryMin: trendSignal.entryMin,
        entryMax: trendSignal.entryMax,
        stopLoss: trendSignal.stopLoss,
        takeProfit: trendSignal.takeProfit,
        validFromMs,
        validUntilMs,
        monitorCandles: completedMonitoringCandles,
        nowMs,
      })
    : null;
  const fallbackPrice = completedMonitoringCandles.at(-1)?.close ??
    lastCompletedEntryCandle?.close ??
    hourly.at(-1)?.close ??
    completedFourHour.at(-1)?.close ??
    completedDaily.at(-1)?.close ??
    0;
  const midpointEntry =
    trendSignal.entryMin != null && trendSignal.entryMax != null
      ? (trendSignal.entryMin + trendSignal.entryMax) / 2
      : fallbackPrice;
  const price = windowEvaluation?.latestPrice ?? fallbackPrice;
  const stopValue = trendSignal.stopLoss ?? (fallbackPrice * (1 - 0.003));
  const targetValue = trendSignal.takeProfit ?? (fallbackPrice * (1 + 0.006));
  const entryValue = windowEvaluation?.status === "READY"
    ? windowEvaluation.latestPrice ?? midpointEntry
    : midpointEntry;
  const currentRewardRisk = trendSignal.stopLoss != null &&
      trendSignal.takeProfit != null &&
      trendSignal.direction !== "WAIT"
    ? Math.abs(targetValue - entryValue) /
      Math.max(Math.abs(entryValue - stopValue), 0.0000001)
    : trendSignal.riskReward;
  const validFrom = validFromMs == null ? undefined : new Date(validFromMs).toISOString();
  const validUntil = validUntilMs == null ? undefined : new Date(validUntilMs).toISOString();

  const signalRsi14 =
    "rsi14" in trendSignal && typeof trendSignal.rsi14 === "number"
      ? trendSignal.rsi14
      : indicatorSet.rsi14;
  const stochasticK =
    "stochasticK" in trendSignal &&
    typeof trendSignal.stochasticK === "number"
      ? trendSignal.stochasticK
      : null;
  const stochasticD =
    "stochasticD" in trendSignal &&
    typeof trendSignal.stochasticD === "number"
      ? trendSignal.stochasticD
      : null;
  const dailyTrend: "Bullish" | "Bearish" | "Neutral" =
    trendSignal.trendDirection === "BUY"
      ? "Bullish"
      : trendSignal.trendDirection === "SELL"
        ? "Bearish"
        : "Neutral";
  const pullbackDetected: Signal["pullbackDetected"] =
    !trendSignal.pullbackEvaluated
      ? "Not evaluated"
      : trendSignal.pullbackConfirmed
        ? "Detected"
        : "Not detected";
  const entryConfirmation: Signal["entryConfirmation"] =
    !strategyFeedsFresh || !monitoringFeedFresh
      ? "Stale data"
      : windowEvaluation?.status === "READY"
      ? "Confirmed"
      : windowEvaluation?.status === "STALE"
        ? "Stale data"
        : direction === "WAIT"
          ? "Not monitored"
          : "Waiting";
  const riskValidation: "Passed" | "Failed" =
    direction !== "WAIT" &&
    trendSignal.stopLoss != null &&
    trendSignal.takeProfit != null &&
    trendSignal.riskReward != null &&
    trendSignal.riskReward >= 1.5 &&
    Number.isFinite(trendSignal.stopLoss) &&
    Number.isFinite(trendSignal.takeProfit) &&
    (direction === "BUY"
      ? trendSignal.stopLoss < midpointEntry &&
        trendSignal.takeProfit > midpointEntry
      : trendSignal.stopLoss > midpointEntry &&
        trendSignal.takeProfit < midpointEntry)
      ? "Passed"
      : "Failed";
  const passedSetupChecks = [
    dailyTrend !== "Neutral",
    pullbackDetected === "Detected",
    riskValidation === "Passed",
  ].filter(Boolean).length;
  const ruleScore = evaluateSignalRuleScore({
    strategyName,
    direction,
    dailyTrend,
    pullbackDetected,
    entryConfirmation,
    riskValidation,
    passed: passedSetupChecks,
    total: 3,
    rsi14: signalRsi14,
  });
  const signalTime =
    trendSignal.candleTime ??
    lastCompletedEntryCandle?.time ??
    new Date(nowMs).toISOString();
  const entryTimeframe =
    trendSignal.entryTimeframe === "H4" ? "H4" as const : "H1" as const;
  const signalKey =
    `${pair}|${entryTimeframe}|${Date.parse(signalTime)}`;
  const signalRequest = {
    signalKey,
    signalTime,
    strategyName,
    pair,
    entryTimeframe,
    ruleGrade: ruleScore.ruleGrade,
    dailyCandles: completedDaily.slice(-60),
    entryCandles: entryCandles.slice(-100),
    monitoringCandles: completedMonitoringCandles.slice(-20),
    entryMin: trendSignal.entryMin,
    entryMax: trendSignal.entryMax,
    entryStatus: (!strategyFeedsFresh || !monitoringFeedFresh) &&
        trendSignal.direction !== "WAIT"
      ? "STALE"
      : windowEvaluation?.status ?? null,
    stochasticK,
    stochasticD,
    direction,
    dailyTrend,
    pullbackDetected,
    entryConfirmation,
    riskValidation,
    rsi14: signalRsi14,
    atr14: indicatorSet.atr14,
    price,
    stop: stopValue,
    target: targetValue,
    ruleScore: ruleScore.ruleScore,
  } satisfies AiSignalRequest;

  const instrument = getInstrument(pair);
  const signal = {
    signalKey,
    signalTime,
    strategyName,
    pair,
    direction,
    timeframe: trendSignal.entryTimeframe === "WAIT" ? "1H" : trendSignal.entryTimeframe,
    passed: passedSetupChecks,
    total: 3,
    rr: currentRewardRisk != null ? `1:${currentRewardRisk.toFixed(1)}` : "—",
    regime: trendSignal.direction === "WAIT" ? "Neutral" : "Trending",
    note: !strategyFeedsFresh
      ? `STRATEGY DATA STALE — ${freshnessReason}`
      : !monitoringFeedFresh
        ? `SETUP AVAILABLE — 15-minute entry monitoring is stale. Refresh monitoring data before confirming an entry. ${trendSignal.reason}`
        : trendSignal.reason,
    time: lastCompletedEntryCandle
      ? new Date(Date.parse(lastCompletedEntryCandle.time) + entryDurationMs).toISOString()
      : daily.at(-1)?.time ?? new Date().toISOString(),
    price,
    ema20: indicatorSet.ema20,
    ema50: indicatorSet.ema50,
    rsi14: signalRsi14,
    atr14: indicatorSet.atr14,
    stochasticK: stochasticK ?? undefined,
    stochasticD: stochasticD ?? undefined,
    candleCount: entryCandles.length,
    entry: entryValue,
    stop: stopValue,
    target: targetValue,
    targetBasis: typeof trendSignal.targetBasis === "string"
      ? trendSignal.targetBasis
      : undefined,
    entryMin: trendSignal.entryMin ?? undefined,
    entryMax: trendSignal.entryMax ?? undefined,
    validFrom,
    validUntil,
    entryStatus: !strategyFeedsFresh && trendSignal.direction !== "WAIT"
      ? "STALE"
      : trendSignal.direction === "WAIT"
        ? undefined
        : windowEvaluation?.status === "MISSED" ||
            windowEvaluation?.status === "INVALIDATED" ||
            windowEvaluation?.status === "EXPIRED"
          ? windowEvaluation.status
          : !monitoringFeedFresh
            ? "STALE"
            : (windowEvaluation?.status as TradePlanWindowStatus | undefined) ?? "STALE",
    monitorPrice: windowEvaluation?.latestPrice ?? undefined,
    monitorTime: windowEvaluation?.latestObservedAt ?? undefined,
    dailyTrend,
    pullbackDetected,
    entryConfirmation,
    riskValidation,
    dataFreshness,
    finalDecision: direction,
    ruleScore: ruleScore.ruleScore,
    ruleGrade: ruleScore.ruleGrade,
    rationale: ruleScore.rationale,
    // The strategy names an entry timeframe even with no setup; only claim
    // one when there is a setup.
    checked: trendSignal.direction === "WAIT" || trendSignal.entryTimeframe === "WAIT"
      ? "Daily trend · no entry setup yet"
      : `Daily trend · ${trendSignal.entryTimeframe} entry`,
    assetClass: instrument?.assetClass,
    marketName: instrument?.name,
    marketOpen,
  } satisfies Signal;

  return { signal, request: signalRequest };
}
