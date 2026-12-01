import { NextResponse, type NextRequest } from "next/server";
import { readJson, requireUser } from "../../../lib/server/http";
import { activateFlow } from "../../../lib/server/strategies-flows";
import { testerErrorResponse } from "../../../lib/server/tester-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Starts running a saved strategy: { strategyId, instruments, mode: "signals" | "paper" }. */
export async function POST(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  try {
    const result = await activateFlow(auth.user, parsed.body);
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    return testerErrorResponse(error, "The strategy could not be started.");
  }
}
