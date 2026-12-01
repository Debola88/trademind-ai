import { NextResponse, type NextRequest } from "next/server";
import { authoriseUrl } from "@trademind/api/lib/brokers/ctrader-oauth";
import { isEnabled } from "@trademind/shared/flags";
import { requireUser } from "../../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Sends the user to cTrader to approve CorraTrade. ?environment=practice|live */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const environment = request.nextUrl.searchParams.get("environment") === "live" ? "live" : "practice";
  if (environment === "live" && (!isEnabled("liveExecution") || auth.user.plan !== "pro")) {
    return NextResponse.redirect(new URL("/settings?broker_error=live_unavailable#connections", request.url));
  }
  try {
    return NextResponse.redirect(authoriseUrl(auth.user.id, environment));
  } catch {
    return NextResponse.redirect(new URL("/settings?broker_error=ctrader_unconfigured#connections", request.url));
  }
}
