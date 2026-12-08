import type { NextRequest } from "next/server";
import { onboardingProgress } from "@trademind/api/lib/onboarding";
import { userRoute } from "../../../lib/server/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Which setup steps the signed-in user has done. */
export function GET(request: NextRequest) {
  return userRoute(request, async (user) => ({ status: 200, body: await onboardingProgress(user.id) }), { unavailable: "Your progress could not be loaded." });
}
