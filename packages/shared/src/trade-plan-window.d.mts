export type TradePlanWindowStatus =
  | "UPCOMING"
  | "MONITORING"
  | "STALE"
  | "READY"
  | "MISSED"
  | "INVALIDATED"
  | "EXPIRED";

export const currentQuoteMaxAgeMs: number;

export function isCurrentQuoteFresh(
  quoteTimestamp: string,
  nowMs?: number,
): boolean;

export function getSignalPlanExpiresAt(
  signalTime: string,
  entryTimeframe: "H1" | "H4",
): string;

export function filterClosedCandles<T extends { time: string }>(
  candles: T[],
  durationMs: number,
  nowMs?: number,
): T[];

export function evaluateTradePlanWindow(options: {
  direction: "BUY" | "SELL";
  entryMin: number;
  entryMax: number;
  stopLoss: number;
  takeProfit: number;
  validFromMs: number;
  validUntilMs: number;
  monitorCandles: Array<{
    time: string;
    high: number;
    low: number;
    close: number;
  }>;
  nowMs?: number;
}): {
  latestPrice: number | null;
  latestObservedAt: string | null;
  status: TradePlanWindowStatus;
};

export function validateActualEntryPrice(options: {
  direction: "BUY" | "SELL";
  actualEntry: number;
  entryMin: number;
  entryMax: number;
  stopLoss: number;
  takeProfit: number;
  minimumRewardRisk?: number;
}): {
  valid: boolean;
  rewardRisk: number | null;
  reason: string;
};
