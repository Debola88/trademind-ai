import { NextRequest, NextResponse } from "next/server";
import { getCandlesBetween, type MarketSymbol } from "@trademind/api/lib/market-data-store";
import { MAX_CANDLES, TIMEFRAME_MS, type ChartTimeframe } from "../../../../lib/charts/trade-window";
import { requireUser } from "../../../../lib/server/http";
import { availableInstrument, UNSUPPORTED_MARKET } from "../../../../lib/server/markets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET ?symbol=&timeframe=&from=&to= : stored candles in a time range, for trade charts. */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;

  const params = request.nextUrl.searchParams;
  const symbol = params.get("symbol") ?? "";
  const timeframe = params.get("timeframe") as ChartTimeframe | null;
  const from = new Date(params.get("from") ?? "");
  const to = new Date(params.get("to") ?? "");

  if (!availableInstrument(symbol)) return NextResponse.json({ error: UNSUPPORTED_MARKET }, { status: 400 });
  if (!timeframe || !(timeframe in TIMEFRAME_MS)) return NextResponse.json({ error: "Unsupported timeframe." }, { status: 400 });
  if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || to <= from) {
    return NextResponse.json({ error: "from and to must be times, with from before to." }, { status: 400 });
  }
  if ((to.getTime() - from.getTime()) / TIMEFRAME_MS[timeframe] > MAX_CANDLES * 2) {
    return NextResponse.json({ error: "That range is too long for this timeframe." }, { status: 400 });
  }

  try {
    const candles = await getCandlesBetween({ symbol: symbol as MarketSymbol, timeframe, from, to, limit: MAX_CANDLES * 2 });
    return NextResponse.json({ candles }, { headers: { "Cache-Control": "private, max-age=60" } });
  } catch (error) {
    console.error("Unable to read chart candles.", error);
    return NextResponse.json({ error: "Price history is temporarily unavailable." }, { status: 503 });
  }
}
