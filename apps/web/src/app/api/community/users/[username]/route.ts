import type { NextRequest } from "next/server";
import { userRoute } from "../../../../../lib/server/route";
import { profileFlow } from "../../../../../lib/server/community-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ username: string }> };

/** A trader's profile, their shared strategies and how you are connected. */
export async function GET(request: NextRequest, context: Context) {
  const { username } = await context.params;
  return userRoute(request, (user) => profileFlow(user, decodeURIComponent(username)), { unavailable: "That profile is temporarily unavailable." });
}
