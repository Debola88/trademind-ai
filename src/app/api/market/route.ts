import { NextRequest, NextResponse } from "next/server";
import {
  getCandles,
  marketSymbols,
  marketTimeframes,
  type MarketSymbol,
  type MarketTimeframe,
} from "@/lib/market-data-store";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/auth";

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
  try {
    if (!(await getAuthenticatedUser(request))) return unauthorizedResponse();
  } catch (error) {
    console.error("Unable to verify market-data request session.", error);
    return NextResponse.json(
      { error: "Authentication is temporarily unavailable." },
      { status: 503 },
    );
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
    (typeof days !== "number" ||
      !Number.isInteger(days) ||
      days < 1 ||
      days > 3650)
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
    const latestCandle = stored.candles[stored.candles.length - 1];

    return NextResponse.json(
      {
        symbol,
        interval: timeframe,
        source: `${stored.source ?? "Unknown provider"} · PostgreSQL`,
        updatedAt: stored.updatedAt,
        latestCandleAt: latestCandle.time,
        current: latestCandle.close,
        candles: stored.candles,
      },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      },
    );
  } catch (error) {
    console.error("Unable to read stored market candles.", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error &&
          error.message === "DATABASE_URL is not configured on the server."
            ? error.message
            : "PostgreSQL market data is unavailable. Check DATABASE_URL and apply database/migrations/001_market_candles.sql.",
      },
      { status: 503 },
    );
  }
}
