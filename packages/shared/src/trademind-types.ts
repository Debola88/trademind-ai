export type PageId =
  | "overview"
  | "market-analysis"
  | "ai-signals"
  | "strategies"
  | "strategy-new"
  | "approvals"
  | "positions"
  | "execution"
  | "community"
  | "strategy-builder"
  | "backtesting"
  | "tester"
  | "portfolio-lab"
  | "paper-trading"
  | "trade-history"
  | "billing"
  | "settings";

import type { AiSignalAnalysis } from "./ai-signal-analysis";

export type Signal = {
  signalKey: string;
  signalTime: string;
  strategyName: "Trend Pullback" | "Trend Trading";
  stochasticK?: number;
  stochasticD?: number;
  pair: string;
  direction: "BUY" | "SELL" | "WAIT";
  timeframe: string;
  passed: number;
  total: number;
  rr: string;
  regime: string;
  note: string;
  time: string;
  price: number;
  ema20: number;
  ema50: number;
  rsi14: number;
  atr14: number;
  candleCount: number;
  entry: number;
  stop: number;
  target: number;
  targetBasis?: string;
  entryMin?: number;
  entryMax?: number;
  validFrom?: string;
  validUntil?: string;
  entryStatus?: "UPCOMING" | "MONITORING" | "STALE" | "READY" | "MISSED" | "INVALIDATED" | "EXPIRED";
  monitorPrice?: number;
  monitorTime?: string;
  dailyTrend: "Bullish" | "Bearish" | "Neutral";
  pullbackDetected: "Detected" | "Not detected" | "Not evaluated";
  entryConfirmation: "Confirmed" | "Waiting" | "Stale data" | "Not monitored";
  riskValidation: "Passed" | "Failed";
  finalDecision: "BUY" | "SELL" | "WAIT";
  ruleScore: number;
  ruleGrade: "A" | "B" | "C" | "D";
  rationale: string[];
  /** What was checked, in words: "Daily trend · 4H entry". */
  checked?: string;
  /** The registry's asset class and full name ("commodity", "Gold"). */
  assetClass?: string;
  marketName?: string;
  /** False while the market is closed: no new trade is suggested then. */
  marketOpen?: boolean;
  aiAnalysis?: AiSignalAnalysis;
  aiDisagreement?: boolean;
  dataFreshness?: {
    status: "FRESH" | "STALE";
    reason: string;
    dailyFetchedAt: string | null;
    entryFetchedAt: string | null;
    monitoringFetchedAt: string | null;
    latestDailyCandleAt: string | null;
    latestDailyCandleCloseAt: string | null;
    latestEntryCandleAt: string | null;
    latestEntryCandleCloseAt: string | null;
    latestMonitoringCandleAt: string | null;
    latestMonitoringCandleCloseAt: string | null;
    storedPrice: number | null;
    storedPriceAt: string | null;
  };
};

export type Position = {
  id: string;
  pair: string;
  side: "Long" | "Short";
  entry: string;
  current: string;
  stop: string;
  target: string;
  pnl: number;
  sizeLots: number;
  status: "OPEN" | "CLOSED";
  openedAt: string;
  closedAt: string | null;
  journal: string;
};

export type PaperRiskPolicy = {
  accountBalanceUsd: number;
  maxRiskPercent: number;
  maxRiskUsd: number;
};

export type MarketCandle = {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
};

export type MarketDataResponse = {
  symbol: string;
  interval: string;
  source: string;
  updatedAt: string | null;
  fetchedAt: string | null;
  latestCandleAt: string;
  latestClosedCandleAt: string | null;
  latestClosedCandleCloseAt: string | null;
  storedPrice: number;
  priceType: "STORED_CANDLE_CLOSE";
  current: number;
  freshness: {
    status: "FRESH" | "STALE";
    reason: string;
    candleAgeMs: number | null;
    fetchAgeMs: number | null;
  };
  candles: MarketCandle[];
};
