export type MarketTimeframe = "15min" | "1h" | "4h" | "1day";

export const marketTimeframeDurationMs: Record<MarketTimeframe, number>;

export function assessMarketDataFreshness(options: {
  timeframe: MarketTimeframe;
  candles: Array<{ time: string }>;
  fetchedAt: string | null;
  nowMs?: number;
}): {
  status: "FRESH" | "STALE";
  reason: string;
  latestCandleAt: string | null;
  latestClosedCandleAt: string | null;
  latestClosedCandleCloseAt: string | null;
  candleAgeMs: number | null;
  fetchAgeMs: number | null;
};
