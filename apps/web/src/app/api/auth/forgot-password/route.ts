import { NextRequest } from "next/server";
import { forgotPasswordFlow } from "../../../../lib/server/account-flows";
import { runFlow } from "../../../../lib/server/account-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Sends a password reset email. The answer is the same whether or not the address has an account. */
export async function POST(request: NextRequest) {
  return runFlow(request, forgotPasswordFlow, "Password reset is temporarily unavailable. Please try again.");
}
