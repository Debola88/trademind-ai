import { NextRequest } from "next/server";
import { signupFlow } from "../../../../lib/server/account-flows";
import { runFlow } from "../../../../lib/server/account-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Creates an unverified Free account and emails a confirmation link. Closed unless PUBLIC_SIGNUP_ENABLED=true. */
export async function POST(request: NextRequest) {
  return runFlow(request, signupFlow, "Sign-up is temporarily unavailable. Please try again.");
}
