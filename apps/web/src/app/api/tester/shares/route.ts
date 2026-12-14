import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { listSharesFlow, shareReportFlow } from "../../../../lib/server/shared-report-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Re-running a test to verify it can take a while.
export const maxDuration = 60;

/** The user's shared reports that are switched on. */
export function GET(request: NextRequest) {
  return userRoute(request, (user) => listSharesFlow(user), { unavailable: "Your shared reports could not be loaded." });
}

/** { runId }: makes a public, verified link to a finished test. */
export function POST(request: NextRequest) {
  return userRoute(request, (user, body) => shareReportFlow(user, body), { unavailable: "The report could not be shared.", readBody: true });
}
