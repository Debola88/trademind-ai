import { getCandles, getLatestCandlesForMarkets, type MarketSymbol, type MarketTimeframe, type StoredCandles } from "@trademind/api/lib/market-data-store";
import { assessMarketDataFreshness } from "@trademind/shared/market-data-freshness";
import type { MarketDataResponse } from "@trademind/shared/trademind-types";

// One stored-candle feed with its freshness: what /api/market returns, and
// what the server-side official signals are built from.

const CANDLES_PER_DAY: Record<MarketTimeframe, number> = { "15min": 96, "1h": 24, "4h": 6, "1day": 1 };

/** No candles are stored for this market and timeframe yet. */
export class NoCandlesError extends Error {
  constructor(symbol: string, timeframe: string) {
    super(`No ${symbol} ${timeframe} candles are stored yet.`);
    this.name = "NoCandlesError";
  }
}

/** The latest stored candles (the last `days`, or the latest 500) and how fresh they are. */
export type MarketFeed = MarketDataResponse & { updatedAt: string | null; current: number; serverTime: string };

/** `latest` asks for only that many of the newest candles (a freshness check needs just a few); without it the default window is read. */
export async function loadMarketFeed(symbol: MarketSymbol, timeframe: MarketTimeframe, days?: number, latest?: number): Promise<MarketFeed> {
  const limit = latest ?? (days ? Math.min(days * CANDLES_PER_DAY[timeframe] + 100, 20_000) : 500);
  const stored = await getCandles({ symbol, timeframe, days, limit });
  if (stored.candles.length === 0) throw new NoCandlesError(symbol, timeframe);
  return toFeed(symbol, timeframe, stored);
}

/** The latest `limit` candles of one timeframe for many markets, in one database query. Markets without candles are left out. */
export async function loadMarketFeeds(symbols: readonly MarketSymbol[], timeframe: MarketTimeframe, limit = 500): Promise<Map<string, MarketFeed>> {
  const stored = await getLatestCandlesForMarkets(symbols, timeframe, limit);
  return new Map([...stored].map(([symbol, candles]) => [symbol, toFeed(symbol, timeframe, candles)]));
}

function toFeed(symbol: MarketSymbol, timeframe: MarketTimeframe, stored: StoredCandles): MarketFeed {
  const latestCandle = stored.candles.at(-1)!;
  const freshness = assessMarketDataFreshness({ timeframe, candles: stored.candles, fetchedAt: stored.fetchedAt });
  const latestClosedCandle = freshness.latestClosedCandleAt ? stored.candles.find((candle) => candle.time === freshness.latestClosedCandleAt) : null;
  const price = latestClosedCandle?.close ?? latestCandle.close;
  return {
    symbol,
    interval: timeframe,
    source: stored.source ?? "stored candles",
    updatedAt: stored.updatedAt,
    fetchedAt: stored.fetchedAt,
    latestCandleAt: latestCandle.time,
    latestClosedCandleAt: freshness.latestClosedCandleAt,
    latestClosedCandleCloseAt: freshness.latestClosedCandleCloseAt,
    freshness,
    storedPrice: price,
    current: price,
    priceType: "STORED_CANDLE_CLOSE",
    // Lets the browser judge which candles have closed by the server's clock.
    serverTime: new Date().toISOString(),
    candles: stored.candles,
  };
}
