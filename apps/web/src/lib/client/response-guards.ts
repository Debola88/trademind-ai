// Checks for the JSON the classic pages receive from the API and keep in
// browser storage, so a malformed or outdated value is rejected instead of
// rendered.

import type { AiSignalAnalysis } from "@trademind/shared/ai-signal-analysis";
import type { MarketCandle, MarketDataResponse, PaperRiskPolicy, Position } from "@trademind/shared/trademind-types";
import type { BacktestResult } from "@/lib/backtest-engine";

/** The Official Signal Settings page's choices, kept in browser storage. */
export type OfficialStrategySettings = {
  pair: string;
  strategy?: "trend-pullback" | "trend-trading";
  maxStopAtrH1?: number;
  maxStopAtrH4?: number;
};

/** A signal's levels handed from the signal dialog to the Paper Trading form. */
export type PendingPaperOrder = {
  pair: string;
  side: "BUY" | "SELL";
  entry: string;
  stop: string;
  target: string;
  quoteTimestamp: string;
  createdAt: number;
};

export type CurrentTiingoQuote = {
  bid: number;
  ask: number;
  quoteTimestamp: string;
  fresh: boolean;
};

export const pendingPaperOrderStorageKey = "trademind.pending-paper-order";

export function isCurrentTiingoQuote(value: unknown): value is CurrentTiingoQuote {
  if (!value || typeof value !== "object") return false;
  const quote = value as Record<string, unknown>;
  return (
    typeof quote.bid === "number" &&
    Number.isFinite(quote.bid) &&
    quote.bid > 0 &&
    typeof quote.ask === "number" &&
    Number.isFinite(quote.ask) &&
    quote.ask >= quote.bid &&
    typeof quote.quoteTimestamp === "string" &&
    Number.isFinite(Date.parse(quote.quoteTimestamp)) &&
    typeof quote.fresh === "boolean"
  );
}

export function isPendingPaperOrder(value: unknown): value is PendingPaperOrder {
  if (!value || typeof value !== "object") {
    return false;
  }
  const order = value as Record<string, unknown>;
  return (
    typeof order.pair === "string" &&
    ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"].includes(order.pair) &&
    (order.side === "BUY" || order.side === "SELL") &&
    typeof order.entry === "string" &&
    Number.isFinite(Number(order.entry)) &&
    Number(order.entry) > 0 &&
    typeof order.stop === "string" &&
    Number.isFinite(Number(order.stop)) &&
    Number(order.stop) > 0 &&
    typeof order.target === "string" &&
    Number.isFinite(Number(order.target)) &&
    Number(order.target) > 0 &&
    typeof order.quoteTimestamp === "string" &&
    Number.isFinite(Date.parse(order.quoteTimestamp)) &&
    typeof order.createdAt === "number" &&
    Number.isFinite(order.createdAt) &&
    Date.now() - order.createdAt < 5 * 60 * 1000
  );
}

export function isOfficialStrategySettings(value: unknown): value is OfficialStrategySettings {
  if (!value || typeof value !== "object") {
    return false;
  }
  const strategy = value as Record<string, unknown>;
  return (
    typeof strategy.pair === "string" &&
    ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"].includes(strategy.pair) &&
    (strategy.strategy === undefined ||
      strategy.strategy === "trend-pullback" ||
      strategy.strategy === "trend-trading") &&
    (strategy.maxStopAtrH1 === undefined ||
      (typeof strategy.maxStopAtrH1 === "number" &&
        Number.isFinite(strategy.maxStopAtrH1) &&
        strategy.maxStopAtrH1 >= 0.1 &&
        strategy.maxStopAtrH1 <= 10)) &&
    (strategy.maxStopAtrH4 === undefined ||
      (typeof strategy.maxStopAtrH4 === "number" &&
        Number.isFinite(strategy.maxStopAtrH4) &&
        strategy.maxStopAtrH4 >= 0.1 &&
        strategy.maxStopAtrH4 <= 10))
  );
}

export function isPositionList(value: unknown): value is Position[] {
  return (
    Array.isArray(value) &&
    value.every(
      (position) =>
        position &&
        typeof position === "object" &&
        typeof position.id === "string" &&
        typeof position.pair === "string" &&
        (position.side === "Long" || position.side === "Short") &&
        typeof position.entry === "string" &&
        typeof position.current === "string" &&
        typeof position.stop === "string" &&
        typeof position.target === "string" &&
        typeof position.pnl === "number" &&
        Number.isFinite(position.pnl) &&
        typeof position.sizeLots === "number" &&
        Number.isFinite(position.sizeLots) &&
        (position.status === "OPEN" || position.status === "CLOSED") &&
        typeof position.openedAt === "string" &&
        (position.closedAt === null || typeof position.closedAt === "string") &&
        typeof position.journal === "string",
    )
  );
}

export function isPaperRiskPolicy(value: unknown): value is PaperRiskPolicy {
  return (
    !!value &&
    typeof value === "object" &&
    "accountBalanceUsd" in value &&
    typeof value.accountBalanceUsd === "number" &&
    Number.isFinite(value.accountBalanceUsd) &&
    "maxRiskPercent" in value &&
    typeof value.maxRiskPercent === "number" &&
    Number.isFinite(value.maxRiskPercent) &&
    "maxRiskUsd" in value &&
    typeof value.maxRiskUsd === "number" &&
    Number.isFinite(value.maxRiskUsd)
  );
}

export function isAiSignalAnalysis(value: unknown): value is AiSignalAnalysis {
  if (!value || typeof value !== "object") return false;
  const analysis = value as Record<string, unknown>;
  return (
    analysis.source === "openai" &&
    ["Strong Buy", "Strong Sell", "Wait / Monitor", "Weak Buy", "Weak Sell"].includes(String(analysis.verdict)) &&
    typeof analysis.confidenceScore === "number" &&
    Number.isFinite(analysis.confidenceScore) &&
    analysis.confidenceScore >= 0 &&
    analysis.confidenceScore <= 100 &&
    typeof analysis.summary === "string" &&
    analysis.summary.trim().length > 0 &&
    Array.isArray(analysis.reasons) &&
    analysis.reasons.length <= 8 &&
    analysis.reasons.every((reason) => typeof reason === "string" && reason.length <= 300) &&
    Array.isArray(analysis.riskFlags) &&
    analysis.riskFlags.length <= 8 &&
    analysis.riskFlags.every((flag) => typeof flag === "string" && flag.length <= 300) &&
    ["Wait", "Monitor", "Consider entry"].includes(String(analysis.suggestedAction)) &&
    ["Entry zone currently confirmed", "Wait for entry-zone confirmation", "No trade"].includes(String(analysis.entryTiming)) &&
    (
      [analysis.suggestedEntry, analysis.suggestedStopLoss, analysis.suggestedTakeProfit].every(
        (price) => price === null,
      ) ||
      [analysis.suggestedEntry, analysis.suggestedStopLoss, analysis.suggestedTakeProfit].every(
        (price) => typeof price === "number" && Number.isFinite(price) && price > 0,
      )
    ) &&
    [analysis.suggestedEntry, analysis.suggestedStopLoss, analysis.suggestedTakeProfit].every(
      (price) => price === null || (typeof price === "number" && Number.isFinite(price)),
    )
  );
}

export function isMarketCandleList(value: unknown): value is MarketCandle[] {
  return (
    Array.isArray(value) &&
    value.every(
      (candle) =>
        candle &&
        typeof candle === "object" &&
        typeof candle.time === "string" &&
        [candle.open, candle.high, candle.low, candle.close].every(
          (price) => typeof price === "number" && Number.isFinite(price) && price > 0,
        ) &&
        candle.high >= Math.max(candle.open, candle.close, candle.low) &&
        candle.low <= Math.min(candle.open, candle.close, candle.high),
    )
  );
}

export function isMarketDataResponse(value: unknown): value is MarketDataResponse {
  if (!value || typeof value !== "object") return false;
  const response = value as Record<string, unknown>;
  const freshness = response.freshness;
  return (
    typeof response.symbol === "string" &&
    typeof response.interval === "string" &&
    typeof response.source === "string" &&
    (response.fetchedAt === null || typeof response.fetchedAt === "string") &&
    typeof response.latestCandleAt === "string" &&
    (response.latestClosedCandleAt === null || typeof response.latestClosedCandleAt === "string") &&
    (response.latestClosedCandleCloseAt === null || typeof response.latestClosedCandleCloseAt === "string") &&
    typeof response.storedPrice === "number" &&
    Number.isFinite(response.storedPrice) &&
    response.priceType === "STORED_CANDLE_CLOSE" &&
    !!freshness &&
    typeof freshness === "object" &&
    "status" in freshness &&
    (freshness.status === "FRESH" || freshness.status === "STALE") &&
    "reason" in freshness &&
    typeof freshness.reason === "string" &&
    "candleAgeMs" in freshness &&
    (freshness.candleAgeMs === null || typeof freshness.candleAgeMs === "number") &&
    "fetchAgeMs" in freshness &&
    (freshness.fetchAgeMs === null || typeof freshness.fetchAgeMs === "number") &&
    "candles" in response &&
    isMarketCandleList(response.candles)
  );
}

function isRuleComparisonMetrics(value: unknown) {
  if (!value || typeof value !== "object") return false;
  const metrics = value as Record<string, unknown>;
  const nonNegativeFields = [
    "totalTrades",
    "closedTrades",
    "winRatePct",
    "maxDrawdownPct",
    "targetsReached",
    "targetReachPct",
  ];
  return (
    nonNegativeFields.every(
    (key) =>
      typeof metrics[key] === "number" &&
      Number.isFinite(metrics[key]) &&
      metrics[key] >= 0,
    ) &&
    typeof metrics.avgR === "number" &&
    Number.isFinite(metrics.avgR) &&
    typeof metrics.totalTrades === "number" &&
    typeof metrics.closedTrades === "number" &&
    typeof metrics.targetsReached === "number" &&
    typeof metrics.targetReachPct === "number" &&
    metrics.closedTrades <= metrics.totalTrades &&
    metrics.targetsReached <= metrics.closedTrades &&
    metrics.targetReachPct <= 100
  );
}

function isRuleComparison(value: unknown) {
  if (!value || typeof value !== "object") return false;
  const comparison = value as Record<string, unknown>;
  const limits = comparison.maxStopAtrByTimeframe;
  return (
    isRuleComparisonMetrics(comparison.baseline) &&
    isRuleComparisonMetrics(comparison.revised) &&
    !!limits &&
    typeof limits === "object" &&
    "H1" in limits &&
    typeof limits.H1 === "number" &&
    Number.isFinite(limits.H1) &&
    limits.H1 > 0 &&
    "H4" in limits &&
    typeof limits.H4 === "number" &&
    Number.isFinite(limits.H4) &&
    limits.H4 > 0
  );
}

export function isBacktestResult(value: unknown): value is BacktestResult {
  if (!value || typeof value !== "object") {
    return false;
  }
  const result = value as Record<string, unknown>;
  return (
    typeof result.source === "string" &&
    typeof result.strategyName === "string" &&
    Array.isArray(result.enabledRules) &&
    result.enabledRules.length === 5 &&
    result.enabledRules.every((rule) => typeof rule === "boolean") &&
    typeof result.symbol === "string" &&
    typeof result.interval === "string" &&
    typeof result.requestedDays === "number" &&
    Number.isFinite(result.requestedDays) &&
    result.requestedDays > 0 &&
    typeof result.startTime === "string" &&
    typeof result.endTime === "string" &&
    typeof result.candleCount === "number" &&
    Number.isFinite(result.candleCount) &&
    typeof result.inSampleCandleCount === "number" &&
    Number.isFinite(result.inSampleCandleCount) &&
    typeof result.outOfSampleStartTime === "string" &&
    typeof result.outOfSampleCandleCount === "number" &&
    Number.isFinite(result.outOfSampleCandleCount) &&
    typeof result.startingBalance === "number" &&
    Number.isFinite(result.startingBalance) &&
    typeof result.endingBalance === "number" &&
    Number.isFinite(result.endingBalance) &&
    typeof result.endingEquity === "number" &&
    Number.isFinite(result.endingEquity) &&
    typeof result.commissionPaidUsd === "number" &&
    Number.isFinite(result.commissionPaidUsd) &&
    typeof result.commissionPerLotPerSideUsd === "number" &&
    Number.isFinite(result.commissionPerLotPerSideUsd) &&
    typeof result.spreadPips === "number" &&
    Number.isFinite(result.spreadPips) &&
    result.spreadPips >= 0 &&
    typeof result.slippagePips === "number" &&
    Number.isFinite(result.slippagePips) &&
    result.slippagePips >= 0 &&
    typeof result.totalReturnPct === "number" &&
    Number.isFinite(result.totalReturnPct) &&
    typeof result.winRatePct === "number" &&
    Number.isFinite(result.winRatePct) &&
    (result.profitFactor === null ||
      (typeof result.profitFactor === "number" &&
        Number.isFinite(result.profitFactor))) &&
    typeof result.maxDrawdownPct === "number" &&
    Number.isFinite(result.maxDrawdownPct) &&
    Array.isArray(result.trades) &&
    result.trades.every(
      (trade) =>
        trade &&
        typeof trade.time === "string" &&
        (trade.side === "Long" || trade.side === "Short") &&
        typeof trade.entry === "number" &&
        Number.isFinite(trade.entry) &&
        typeof trade.exit === "number" &&
        Number.isFinite(trade.exit) &&
        typeof trade.lots === "number" &&
        Number.isFinite(trade.lots) &&
        typeof trade.commissionUsd === "number" &&
        Number.isFinite(trade.commissionUsd) &&
        typeof trade.netR === "number" &&
        Number.isFinite(trade.netR) &&
        typeof trade.pnl === "number" &&
        Number.isFinite(trade.pnl) &&
        typeof trade.unrealizedPnl === "number" &&
        Number.isFinite(trade.unrealizedPnl) &&
        ["Target", "Stop", "Reversal", "Open"].includes(trade.result),
    ) &&
    Array.isArray(result.equityCurve) &&
    result.equityCurve.every(
      (point) =>
        point &&
        typeof point.time === "string" &&
        typeof point.value === "number" &&
        Number.isFinite(point.value),
    ) &&
    (result.ruleComparison === undefined ||
      isRuleComparison(result.ruleComparison))
  );
}

export function isOptionalBacktestResult(
  value: unknown,
): value is BacktestResult | null {
  return value === null || isBacktestResult(value);
}
