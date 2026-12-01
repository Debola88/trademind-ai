import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { moderateFlow, reportsFlow } from "../../../../lib/server/community-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Open reports (moderators only). */
export function GET(request: NextRequest) {
  return userRoute(request, (user) => reportsFlow(user), { unavailable: "Reports are temporarily unavailable." });
}

/** { reportId, action: "dismiss" | "delete" | "timeout" | "ban", hours?, reason? } */
export function POST(request: NextRequest) {
  return userRoute(request, (user, body) => moderateFlow(user, body), { unavailable: "The decision could not be saved.", readBody: true });
}
