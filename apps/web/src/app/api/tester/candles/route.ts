import { NextRequest, NextResponse } from "next/server";
import { getEntitlements } from "@trademind/api/lib/entitlements";
import {
  getCandlesForTester,
  marketSymbols,
  type MarketSymbol,
  type MarketTimeframe,
} from "@trademind/api/lib/market-data-store";
import { encodeCandles } from "@trademind/shared/tester/candle-codec";
import { authorizeCandleRequest } from "@trademind/shared/tester/entitlements";
import { requireUser } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const storedTimeframe: Record<string, MarketTimeframe> = {
  M15: "15min",
  H1: "1h",
  H4: "4h",
  D1: "1day",
};

/**
 * Candles for the strategy tester, in a compact columnar format. The user's
 * plan decides which pairs and timeframes they may download and how far back.
 */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;

  const { searchParams } = request.nextUrl;
  const symbol = searchParams.get("symbol") ?? "";
  const timeframe = searchParams.get("timeframe") ?? "";
  if (!marketSymbols.includes(symbol as MarketSymbol)) {
    return NextResponse.json({ error: "Unsupported currency pair." }, { status: 400 });
  }
  if (!Object.hasOwn(storedTimeframe, timeframe)) {
    return NextResponse.json(
      { error: "timeframe must be one of M15, H1, H4 or D1." },
      { status: 400 },
    );
  }

  const { limits } = getEntitlements(auth.user);
  const decision = authorizeCandleRequest(limits, {
    symbol,
    timeframe: timeframe as "M15" | "H1" | "H4" | "D1",
  });
  if (!decision.ok) {
    return NextResponse.json({ error: decision.message }, { status: decision.status });
  }

  try {
    const candles = await getCandlesForTester({
      symbol: symbol as MarketSymbol,
      timeframe: storedTimeframe[timeframe],
      sinceMs: decision.sinceMs,
    });
    if (candles.length === 0) {
      return NextResponse.json(
        { error: `No ${symbol} ${timeframe} candles are stored yet.` },
        { status: 503 },
      );
    }
    return NextResponse.json(
      { symbol, timeframe, ...encodeCandles(candles) },
      { headers: { "Cache-Control": "private, max-age=600" } },
    );
  } catch (error) {
    console.error("Unable to load tester candles.", error);
    return NextResponse.json(
      { error: "Historical candles are temporarily unavailable." },
      { status: 503 },
    );
  }
}
