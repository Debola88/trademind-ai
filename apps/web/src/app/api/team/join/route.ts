import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { acceptFlow, inviteInfoFlow } from "../../../../lib/server/team-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ?token=...: who an invite link is from and for. */
export function GET(request: NextRequest) {
  return userRoute(request, () => inviteInfoFlow(request.nextUrl.searchParams.get("token")), { unavailable: "The invite could not be read." });
}

/** { token }: accepts the invite as the signed-in person. */
export function POST(request: NextRequest) {
  return userRoute(request, (user, body) => acceptFlow(user, body), { unavailable: "The invite could not be accepted.", readBody: true });
}
