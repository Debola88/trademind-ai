import type { NextRequest } from "next/server";
import { liveAnnouncements } from "@trademind/api/lib/admin/announcements";
import { userRoute } from "../../../lib/server/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Announcements from the team that this user should see now. */
export function GET(request: NextRequest) {
  return userRoute(request, async (user) => ({ status: 200, body: { announcements: await liveAnnouncements(user.plan) } }), { unavailable: "Announcements are unavailable." });
}
