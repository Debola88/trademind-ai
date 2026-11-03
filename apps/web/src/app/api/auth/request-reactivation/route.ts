import { NextRequest } from "next/server";
import { requestReactivationFlow } from "../../../../lib/server/account-flows";
import { runFlow } from "../../../../lib/server/account-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Emails a reactivation link to a deactivated account. The answer is the same whether or not the address has one. */
export async function POST(request: NextRequest) {
  return runFlow(request, requestReactivationFlow, "This is temporarily unavailable. Please try again.");
}
