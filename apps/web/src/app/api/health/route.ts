import { NextResponse } from "next/server";
import { getPool } from "@trademind/api/lib/market-data-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * For uptime monitors: 200 when the app can reach its database, 503 when it
 * cannot. It needs no sign-in and reveals nothing beyond that and how old the
 * newest hourly candle is. A candle that looks old on a weekend is normal, so
 * data freshness is reported but does not change the status; the scheduled data
 * refresh already fails loudly when data goes stale.
 */
export async function GET() {
  try {
    const result = await getPool().query<{ latest: Date | null }>(
      `SELECT MAX(candle_time) AS latest FROM market_candles
       WHERE symbol = 'EUR/USD' AND timeframe = '1h' AND source = 'Tiingo'`,
    );
    const latest = result.rows[0]?.latest ?? null;
    return NextResponse.json(
      {
        status: "ok",
        latestHourlyCandleAgeMinutes: latest ? Math.round((Date.now() - latest.getTime()) / 60_000) : null,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Health check failed.", error);
    return NextResponse.json({ status: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
