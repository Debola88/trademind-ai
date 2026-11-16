import { NextRequest, NextResponse } from "next/server";
import {
  getCandles,
  marketSymbols,
  marketTimeframes,
  type MarketSymbol,
  type MarketTimeframe,
} from "@trademind/api/lib/market-data-store";
import {
  assessMarketDataFreshness,
  type MarketTimeframe as FreshnessTimeframe,
} from "@trademind/shared/market-data-freshness";
import { requireUser, hasValidBearerToken } from "../../../lib/server/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const timeframeMap: Record<string, MarketTimeframe> = {
  "15m": "15min",
  "15min": "15min",
  "1H": "1h",
  "1h": "1h",
  "4H": "4h",
  "4h": "4h",
  "1D": "1day",
  "1d": "1day",
  "1day": "1day",
};
const candlesPerDay: Record<MarketTimeframe, number> = {
  "15min": 96,
  "1h": 24,
  "4h": 6,
  "1day": 1,
};

export async function GET(request: NextRequest) {
  if (!hasValidBearerToken(request)) {
    const auth = await requireUser(request);
    if (auth.response) return auth.response;
  }

  const { searchParams } = request.nextUrl;
  const symbol = searchParams.get("symbol") ?? "EUR/USD";
  const requestedTimeframe = searchParams.get("timeframe") ?? "1H";
  const timeframe = timeframeMap[requestedTimeframe];
  const daysValue = searchParams.get("days");
  const days = daysValue === null ? undefined : Number(daysValue);

  if (!marketSymbols.includes(symbol as MarketSymbol)) {
    return NextResponse.json(
      { error: "Unsupported currency pair." },
      { status: 400 },
    );
  }
  if (!timeframe || !marketTimeframes.includes(timeframe)) {
    return NextResponse.json(
      { error: "Unsupported timeframe." },
      { status: 400 },
    );
  }
  if (
    daysValue !== null &&
    (!Number.isInteger(days) || (days ?? 0) < 1 || (days ?? 0) > 3650)
  ) {
    return NextResponse.json(
      { error: "Historical range must be an integer between 1 and 3650 days." },
      { status: 400 },
    );
  }

  const limit = days
    ? Math.min(days * candlesPerDay[timeframe] + 100, 20_000)
    : 500;
  try {
    const stored = await getCandles({
      symbol: symbol as MarketSymbol,
      timeframe,
      days,
      limit,
    });
    if (stored.candles.length === 0) {
      return NextResponse.json(
        {
          error: `No ${symbol} ${timeframe} candles are stored yet. Run the protected market-data ingestion endpoint first.`,
        },
        { status: 503 },
      );
    }
    const latestCandle = stored.candles.at(-1)!;
    const freshness = assessMarketDataFreshness({
      timeframe: timeframe as FreshnessTimeframe,
      candles: stored.candles,
      fetchedAt: stored.fetchedAt,
    });
    const latestClosedCandle = freshness.latestClosedCandleAt
      ? stored.candles.find(
          (candle) => candle.time === freshness.latestClosedCandleAt,
        )
      : null;
    return NextResponse.json(
      {
        symbol,
        interval: timeframe,
        source: `${stored.source ?? "Unknown provider"} · PostgreSQL`,
        updatedAt: stored.updatedAt,
        fetchedAt: stored.fetchedAt,
        latestCandleAt: latestCandle.time,
        latestClosedCandleAt: freshness.latestClosedCandleAt,
        latestClosedCandleCloseAt: freshness.latestClosedCandleCloseAt,
        freshness,
        storedPrice: latestClosedCandle?.close ?? latestCandle.close,
        current: latestClosedCandle?.close ?? latestCandle.close,
        priceType: "STORED_CANDLE_CLOSE",
        // Lets the browser judge "which candles have closed" by the server's
        // clock instead of the device's.
        serverTime: new Date().toISOString(),
        candles: stored.candles,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("Unable to read stored market candles.", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error &&
          error.message === "DATABASE_URL is not configured on the server."
            ? error.message
            : "PostgreSQL market data is unavailable. Check DATABASE_URL and apply packages/database/migrations/001_market_candles.sql.",
      },
      { status: 503 },
    );
  }
}
