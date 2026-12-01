import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "../../../lib/server/http";
import { signalsFlow } from "../../../lib/server/strategies-flows";
import { badId, isUuid, testerErrorResponse } from "../../../lib/server/tester-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Signals from the user's own running strategies, newest first. ?deployment= narrows to one. */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const deployment = request.nextUrl.searchParams.get("deployment");
  if (deployment !== null && !isUuid(deployment)) return badId();
  try {
    const result = await signalsFlow(auth.user, deployment);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return testerErrorResponse(error, "Signals are temporarily unavailable.");
  }
}
