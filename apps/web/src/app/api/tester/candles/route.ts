import { NextRequest, NextResponse } from "next/server";
import { getEntitlements } from "@trademind/api/lib/entitlements";
import { getCandlesForTester, type MarketTimeframe } from "@trademind/api/lib/market-data-store";
import { authorizeRunDownload, getRunForDownload, isConversionDownload, isSignalDownload } from "@trademind/api/lib/tester-store";
import { encodeCandles } from "@trademind/shared/tester/candle-codec";
import { authorizeCandleRequest } from "@trademind/shared/tester/entitlements";
import { requireUser } from "../../../../lib/server/http";
import { isUuid } from "../../../../lib/server/tester-http";
import { availableInstrument, UNSUPPORTED_MARKET } from "../../../../lib/server/markets";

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
 * plan decides which markets and timeframes they may download and how far back,
 * and a registered, active test run (the `run` parameter) must exist.
 */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;

  const { searchParams } = request.nextUrl;
  const symbol = searchParams.get("symbol") ?? "";
  const timeframe = searchParams.get("timeframe") ?? "";
  if (!availableInstrument(symbol, { allowReference: true })) {
    return NextResponse.json({ error: UNSUPPORTED_MARKET }, { status: 400 });
  }
  if (!Object.hasOwn(storedTimeframe, timeframe)) {
    return NextResponse.json(
      { error: "timeframe must be one of M15, H1, H4 or D1." },
      { status: 400 },
    );
  }

  const runId = searchParams.get("run");
  if (!isUuid(runId)) {
    return NextResponse.json(
      { error: "Candles are only served to a registered test. Start a test first." },
      { status: 400 },
    );
  }

  try {
    // Downloads are tied to a registered test so the monthly limit cannot be
    // skipped by calling this endpoint directly.
    const run = await getRunForDownload(auth.user.id, runId);
    const allowed = authorizeRunDownload(run, { symbol, timeframe });
    if (!allowed.ok) {
      return NextResponse.json({ error: allowed.message }, { status: allowed.status });
    }
    const { limits } = getEntitlements(auth.user);
    const decision = authorizeCandleRequest(limits, {
      symbol,
      timeframe: timeframe as "M15" | "H1" | "H4" | "D1",
      // Exchange-rate closes for a tested market (EUR/USD for GER40).
      purpose: run && isConversionDownload(run, { symbol, timeframe })
        ? "conversion"
        : run && isSignalDownload(run, { symbol })
          ? "signal"
          : "market",
    });
    if (!decision.ok) {
      return NextResponse.json({ error: decision.message }, { status: decision.status });
    }
    const candles = await getCandlesForTester({
      symbol,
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
