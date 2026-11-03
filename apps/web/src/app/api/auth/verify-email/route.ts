import { NextRequest } from "next/server";
import { verifyEmailFlow } from "../../../../lib/server/account-flows";
import { runFlow } from "../../../../lib/server/account-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Spends a confirmation token. A POST, never a GET, so mail scanners that open links cannot use it up. */
export async function POST(request: NextRequest) {
  return runFlow(request, verifyEmailFlow, "Email confirmation is temporarily unavailable. Please try again.");
}
