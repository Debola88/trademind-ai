import { NextRequest, NextResponse } from "next/server";
import { marketTimeframes, type MarketSymbol, type MarketTimeframe } from "@trademind/api/lib/market-data-store";
import { loadMarketFeed, NoCandlesError } from "../../../lib/server/market-feed";
import { requireUser, hasValidBearerToken } from "../../../lib/server/http";
import { availableInstrument, UNSUPPORTED_MARKET } from "../../../lib/server/markets";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Chart spellings ("1H"), stored names ("1h") and strategy names ("H1") all work.
const timeframeMap: Record<string, MarketTimeframe> = {
  M15: "15min",
  H1: "1h",
  H4: "4h",
  D1: "1day",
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

export async function GET(request: NextRequest) {
  const isJob = hasValidBearerToken(request);
  if (!isJob) {
    const auth = await requireUser(request);
    if (auth.response) return auth.response;
  }

  const { searchParams } = request.nextUrl;
  const symbol = searchParams.get("symbol") ?? "EUR/USD";
  const requestedTimeframe = searchParams.get("timeframe") ?? "1H";
  const timeframe = timeframeMap[requestedTimeframe];
  const daysValue = searchParams.get("days");
  const days = daysValue === null ? undefined : Number(daysValue);
  // Optional: only the newest N candles (the refresh job's freshness check asks for a handful, not 500).
  const latestValue = searchParams.get("limit");
  const latest = latestValue === null ? undefined : Number(latestValue);

  // Only the refresh job (with the ingest secret) may read the signal-only bond markets here.
  if (!availableInstrument(symbol, { allowReference: isJob })) {
    return NextResponse.json({ error: UNSUPPORTED_MARKET }, { status: 400 });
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

  if (latestValue !== null && (!Number.isInteger(latest) || (latest ?? 0) < 1 || (latest ?? 0) > 500)) {
    return NextResponse.json({ error: "limit must be an integer between 1 and 500." }, { status: 400 });
  }

  try {
    const feed = await loadMarketFeed(symbol as MarketSymbol, timeframe, days, latest);
    return NextResponse.json(feed, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof NoCandlesError) return NextResponse.json({ error: error.message }, { status: 503 });
    console.error("Unable to read stored market candles.", error);
    return NextResponse.json({ error: "Price history is temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}
