import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../lib/server/admin-route";
import { planSettingsFlow, savePlanSettingsFlow } from "../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Plan limits: the defaults, the owner's edits and what is in force. Owner only. */
export function GET(request: NextRequest) {
  return adminRoute(request, "settings.edit", () => planSettingsFlow(), { unavailable: "Settings could not be loaded." });
}

/** Save plan limits. Owner only, with the authenticator code. */
export function POST(request: NextRequest) {
  return adminRoute(request, "settings.edit", (user, body) => savePlanSettingsFlow(user, body), { unavailable: "Settings could not be saved.", readBody: true, stepUp: true });
}
