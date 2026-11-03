import { NextRequest } from "next/server";
import { reactivateFlow } from "../../../../lib/server/account-flows";
import { runFlow } from "../../../../lib/server/account-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Spends a reactivation token. A POST, never a GET, so mail scanners that open links cannot use it up. */
export async function POST(request: NextRequest) {
  return runFlow(request, reactivateFlow, "Reactivation is temporarily unavailable. Please try again.");
}
