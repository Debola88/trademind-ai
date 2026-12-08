import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../lib/server/admin-route";
import { announcementActionFlow, announcementsFlow } from "../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: NextRequest) {
  return adminRoute(request, "comms.view", () => announcementsFlow(), { unavailable: "Announcements could not be loaded." });
}

/** Create an announcement, or end one now. */
export function POST(request: NextRequest) {
  return adminRoute(request, "comms.send", (user, body) => announcementActionFlow(user, body), { unavailable: "The announcement could not be saved.", readBody: true });
}
