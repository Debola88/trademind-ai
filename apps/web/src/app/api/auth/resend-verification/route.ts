import { NextRequest } from "next/server";
import { resendVerificationFlow } from "../../../../lib/server/account-flows";
import { runFlow } from "../../../../lib/server/account-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Sends a new confirmation email. The answer is the same whether or not the address has an account. */
export async function POST(request: NextRequest) {
  return runFlow(request, resendVerificationFlow, "This is temporarily unavailable. Please try again.");
}
