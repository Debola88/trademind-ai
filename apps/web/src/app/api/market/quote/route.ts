import { NextRequest, NextResponse } from "next/server";
import {
  marketSymbols,
  type MarketSymbol,
} from "@trademind/api/lib/market-data-store";
import { requireUser } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type TiingoQuote = {
  ticker?: string;
  quoteTimestamp?: string;
  bidPrice?: number | null;
  askPrice?: number | null;
  midPrice?: number | null;
  bidSize?: number | null;
  askSize?: number | null;
};

function toTiingoTicker(symbol: MarketSymbol): string {
  return symbol.replace("/", "").toUpperCase();
}

export async function GET(request: NextRequest) {
  // Require an authenticated TradeMind user.
  const auth = await requireUser(request);
  if (auth.response) return auth.response;

  const symbol = (
    request.nextUrl.searchParams.get("symbol") ?? "EUR/USD"
  ) as MarketSymbol;

  if (!marketSymbols.includes(symbol)) {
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

  const ticker = toTiingoTicker(symbol);
  const url = new URL(
    `https://api.tiingo.com/tiingo/fx/${ticker}/top`,
  );

  try {
    const response = await fetch(url, {
      headers: {
        Authorization: `Token ${apiKey}`,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      console.error(
        `Tiingo quote request failed for ${symbol}: HTTP ${response.status}`,
      );

      return NextResponse.json(
        {
          error: `Tiingo could not fetch the latest ${symbol} quote.`,
          providerStatus: response.status,
        },
        { status: response.status === 429 ? 429 : 502 },
      );
    }

    const payload: unknown = await response.json();

    const rows: TiingoQuote[] = Array.isArray(payload)
      ? payload as TiingoQuote[]
      : [payload as TiingoQuote];

    const quote = rows.find(
      (row) =>
        row &&
        typeof row === "object" &&
        (!row.ticker ||
          row.ticker.toUpperCase() === ticker),
    );

    if (!quote) {
      return NextResponse.json(
        { error: `Tiingo returned no current quote for ${symbol}.` },
        { status: 502 },
      );
    }

    const bidPrice =
      quote.bidPrice == null ? null : Number(quote.bidPrice);

    const askPrice =
      quote.askPrice == null ? null : Number(quote.askPrice);

    const midPrice =
      quote.midPrice == null
        ? bidPrice !== null && askPrice !== null
          ? (bidPrice + askPrice) / 2
          : null
        : Number(quote.midPrice);

    return NextResponse.json(
      {
        symbol,
        source: "Tiingo FX top-of-book",
        quoteTimestamp: quote.quoteTimestamp ?? null,
        receivedAt: new Date().toISOString(),
        bidPrice,
        askPrice,
        midPrice,
        bidSize:
          quote.bidSize == null ? null : Number(quote.bidSize),
        askSize:
          quote.askSize == null ? null : Number(quote.askSize),
      },
      {
        headers: {
          "Cache-Control": "private, no-store, max-age=0",
        },
      },
    );
  } catch (error) {
    console.error(
      `Unable to fetch the latest Tiingo quote for ${symbol}.`,
      error,
    );

    return NextResponse.json(
      {
        error:
          "Unable to reach Tiingo for the latest quote. Try again shortly.",
      },
      { status: 502 },
    );
  }
}
