import { NextRequest, NextResponse } from "next/server";
import {
  marketSymbols,
  type MarketSymbol,
} from "@trademind/api/lib/market-data-store";
import { fetchTiingoFxQuote } from "@trademind/api/lib/tiingo-market-data.mjs";
import { isCurrentQuoteFresh } from "@trademind/shared/trade-plan-window";
import { requireUser } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;

  const symbol = request.nextUrl.searchParams.get("symbol");
  if (!marketSymbols.includes(symbol as MarketSymbol)) {
    return NextResponse.json(
      { error: "Unsupported currency pair." },
      { status: 400 },
    );
  }

  const apiKey = process.env.TIINGO_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "TIINGO_API_KEY is not configured on the server." },
      { status: 503 },
    );
  }

  try {
    const quote = await fetchTiingoFxQuote({
      apiKey,
      symbol: symbol as MarketSymbol,
    });
    return NextResponse.json(
      {
        symbol,
        ...quote,
        fresh: isCurrentQuoteFresh(quote.quoteTimestamp),
        priceType: "LIVE_PROVIDER_QUOTE",
        serverTime: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("Unable to fetch the current Tiingo FX quote.", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "The current Tiingo quote is unavailable.",
      },
      { status: 503 },
    );
  }
}
