import { NextRequest } from "next/server";
import { resetPasswordFlow } from "../../../../lib/server/account-flows";
import { runFlow } from "../../../../lib/server/account-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Sets a new password from a reset token and signs the user out everywhere. */
export async function POST(request: NextRequest) {
  return runFlow(request, resetPasswordFlow, "Password reset is temporarily unavailable. Please try again.");
}
