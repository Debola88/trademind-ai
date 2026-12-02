import { after, NextResponse, type NextRequest } from "next/server";
import { hasCronAuthorization } from "../../../../lib/server/http";
import { dueSchedules, runMarketRefresh } from "../../../../lib/server/market-refresh";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// A full run (all markets, every timeframe, just after midnight UTC) takes a
// few minutes; the scheduler gets its answer at once and the work continues.
export const maxDuration = 300;

/**
 * Called every 15 minutes by the outside scheduler with
 * "Authorization: Bearer <CRON_SECRET or MARKET_DATA_INGEST_SECRET>".
 * Answers 202 straight away; the refresh runs after the response.
 */
async function handle(request: NextRequest, trigger: string) {
  if (!hasCronAuthorization(request)) {
    return NextResponse.json({ error: "A valid job bearer token is required." }, { status: 401 });
  }
  const now = new Date();
  const origin = process.env.MARKET_DATA_API_URL || request.nextUrl.origin;
  after(async () => {
    try {
      const results = await runMarketRefresh(origin, now, undefined, trigger);
      if (results === null) console.log("Market refresh skipped: the previous run is still going.");
    } catch (error) {
      console.error("Market refresh failed to start.", error);
    }
  });
  return NextResponse.json({ accepted: true, schedules: dueSchedules(now) }, { status: 202 });
}

export function GET(request: NextRequest) {
  return handle(request, "cron");
}

export function POST(request: NextRequest) {
  return handle(request, request.headers.get("x-job-trigger") ?? "manual");
}
