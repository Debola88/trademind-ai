import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  ingestProviderCandles,
  marketSymbols,
  marketTimeframes,
} from "@/lib/market-data-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function hasValidBearerToken(request: NextRequest) {
  const secret = process.env.MARKET_DATA_INGEST_SECRET;
  if (!secret) {
    return false;
  }

  const authorization = request.headers.get("authorization") ?? "";
  const supplied = authorization.startsWith("Bearer ")
    ? authorization.slice("Bearer ".length)
    : "";
  const expectedBytes = Buffer.from(secret);
  const suppliedBytes = Buffer.from(supplied);
  return (
    expectedBytes.length === suppliedBytes.length &&
    timingSafeEqual(expectedBytes, suppliedBytes)
  );
}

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
  if (!process.env.TWELVE_DATA_API_KEY) {
    return NextResponse.json(
      { error: "TWELVE_DATA_API_KEY is not configured on the server." },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { error: "Request body must be a JSON object." },
      { status: 400 },
    );
  }

  const input = body as Record<string, unknown>;
  const symbol = input.symbol;
  const timeframe = input.timeframe;
  const count = input.count ?? 10_000;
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
  if (
    typeof count !== "number" ||
    !Number.isInteger(count) ||
    count < 2_000 ||
    count > 20_000
  ) {
    return NextResponse.json(
      { error: "count must be an integer between 2000 and 20000 candles." },
      { status: 400 },
    );
  }

  try {
    const result = await ingestProviderCandles({
      symbol: symbol as (typeof marketSymbols)[number],
      timeframe: timeframe as (typeof marketTimeframes)[number],
      count,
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
