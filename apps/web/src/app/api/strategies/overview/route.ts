import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "../../../../lib/server/http";
import { overviewFlow } from "../../../../lib/server/strategies-flows";
import { testerErrorResponse } from "../../../../lib/server/tester-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Saved strategies with their status, latest test and live results. */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  try {
    const result = await overviewFlow(auth.user);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return testerErrorResponse(error, "Your strategies are temporarily unavailable.");
  }
}
