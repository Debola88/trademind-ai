import { NextRequest, NextResponse } from "next/server";
import { fetchProviderQuote } from "@trademind/api/lib/market-data/providers";
import { isCurrentQuoteFresh } from "@trademind/shared/trade-plan-window";
import { requireUser } from "../../../../lib/server/http";
import { availableInstrument, UNSUPPORTED_MARKET } from "../../../../lib/server/markets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The current bid and ask for a market, from that market's own data source. */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;

  const symbol = request.nextUrl.searchParams.get("symbol");
  const instrument = availableInstrument(symbol);
  if (!instrument) {
    return NextResponse.json({ error: UNSUPPORTED_MARKET }, { status: 400 });
  }

  try {
    const quote = await fetchProviderQuote(instrument);
    return NextResponse.json(
      {
        symbol: instrument.symbol,
        ...quote,
        fresh: isCurrentQuoteFresh(quote.quoteTimestamp),
        priceType: "LIVE_PROVIDER_QUOTE",
        serverTime: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error(`Unable to fetch the current ${instrument.symbol} quote.`, error);
    return NextResponse.json(
      // The cause is logged above; it can name server settings, so it is not shown.
      { error: "The current quote is unavailable. Try again in a moment." },
      { status: 503 },
    );
  }
}
