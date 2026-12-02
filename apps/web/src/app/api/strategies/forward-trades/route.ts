import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "../../../../lib/server/http";
import { forwardTradesFlow } from "../../../../lib/server/strategies-flows";
import { testerErrorResponse } from "../../../../lib/server/tester-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every paper trade the user's strategies have opened (forward tests), for Positions. */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  try {
    const result = await forwardTradesFlow(auth.user);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return testerErrorResponse(error, "Your forward-test trades are temporarily unavailable.");
  }
}
