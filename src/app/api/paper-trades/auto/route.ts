import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { syncForwardTestTrades } from "@/lib/paper-trade-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function hasValidBearerToken(request: NextRequest) {
  const secret = process.env.MARKET_DATA_INGEST_SECRET;
  if (!secret) return false;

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

  try {
    const result = await syncForwardTestTrades();
    return NextResponse.json({
      success: true,
      message: `Forward test synchronized: ${result.settledTrades} trade(s) settled, ${result.newTrades} new trade(s) opened.`,
      ...result,
    });
  } catch (error) {
    console.error("Automated forward test synchronization failed:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "An unexpected error occurred during forward test synchronization.",
      },
      { status: 500 },
    );
  }
}
