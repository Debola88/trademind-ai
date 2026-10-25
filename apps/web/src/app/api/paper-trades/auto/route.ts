import { NextRequest, NextResponse } from "next/server";
import { syncForwardTestTrades } from "@trademind/api/lib/paper-trade-store";
import { hasValidBearerToken } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
    console.error("Automated forward test synchronization failed.", error);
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
