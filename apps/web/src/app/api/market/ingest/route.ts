import { NextRequest, NextResponse } from "next/server";
import {
  ingestProviderCandles,
  marketSymbols,
  marketTimeframes,
} from "@trademind/api/lib/market-data-store";
import {
  hasValidBearerToken,
  readJson,
} from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const refreshCountRange = { min: 1, max: 500 } as const;
const backfillCountRange = { min: 2_000, max: 20_000 } as const;

export async function POST(request: NextRequest) {
  if (!process.env.MARKET_DATA_INGEST_SECRET) {
    return NextResponse.json(
      { error: "MARKET_DATA_INGEST_SECRET is not configured on the server." },
      { status: 503 },
    );
  }
  if (!hasValidBearerToken(request)) {
    return NextResponse.json(
      { error: "A valid ingestion bearer token is required." },
      { status: 401 },
    );
  }
  if (!process.env.TIINGO_API_KEY) {
    return NextResponse.json(
      { error: "TIINGO_API_KEY is not configured on the server." },
      { status: 503 },
    );
  }

  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  if (!parsed.body || typeof parsed.body !== "object") {
    return NextResponse.json(
      { error: "Request body must be a JSON object." },
      { status: 400 },
    );
  }

  const input = parsed.body as Record<string, unknown>;
  const symbol = input.symbol;
  const timeframe = input.timeframe;
  const mode = input.mode ?? "refresh";
  const count = input.count ?? (mode === "backfill" ? 5_000 : 10);
  if (
    typeof symbol !== "string" ||
    !marketSymbols.includes(symbol as (typeof marketSymbols)[number])
  ) {
    return NextResponse.json(
      { error: "Choose a supported currency pair." },
      { status: 400 },
    );
  }
  if (
    typeof timeframe !== "string" ||
    !marketTimeframes.includes(timeframe as (typeof marketTimeframes)[number])
  ) {
    return NextResponse.json(
      { error: "Choose a supported timeframe." },
      { status: 400 },
    );
  }
  if (mode !== "refresh" && mode !== "backfill") {
    return NextResponse.json(
      { error: "mode must be either refresh or backfill." },
      { status: 400 },
    );
  }
  const range = mode === "backfill" ? backfillCountRange : refreshCountRange;
  if (
    typeof count !== "number" ||
    !Number.isInteger(count) ||
    count < range.min ||
    count > range.max
  ) {
    return NextResponse.json(
      {
        error: `count must be an integer between ${range.min} and ${range.max} candles for ${mode} mode.`,
      },
      { status: 400 },
    );
  }

  try {
    const result = await ingestProviderCandles({
      symbol: symbol as (typeof marketSymbols)[number],
      timeframe: timeframe as (typeof marketTimeframes)[number],
      count,
      allowShortfall: mode === "backfill",
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("Market candle ingestion failed.", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "An unexpected market data ingestion error occurred.",
      },
      { status: 502 },
    );
  }
}
