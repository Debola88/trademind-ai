import type { NextRequest } from "next/server";
import { userRoute } from "../../../lib/server/route";
import { inviteFlow, removeMemberFlow, teamFlow } from "../../../lib/server/team-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The team the person runs and the team they belong to. */
export function GET(request: NextRequest) {
  return userRoute(request, (user) => teamFlow(user), { unavailable: "Your team could not be loaded." });
}

/** { email }: invites someone; answers with the invite link's path, shown once. */
export function POST(request: NextRequest) {
  return userRoute(request, (user, body) => inviteFlow(user, body), { unavailable: "The invite could not be created.", readBody: true });
}

/** ?id=...: removes a member or cancels an invite. */
export function DELETE(request: NextRequest) {
  return userRoute(request, (user) => removeMemberFlow(user, request.nextUrl.searchParams.get("id")), { unavailable: "The team could not be changed." });
}
