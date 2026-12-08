import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { meFlow, updateMeFlow } from "../../../../lib/server/community-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The signed-in user's community profile. */
export function GET(request: NextRequest) {
  return userRoute(request, (user) => meFlow(user), { unavailable: "The community is temporarily unavailable." });
}

/** { username?, displayName?, bio? }. Usernames can be changed; see checkUsername. */
export function POST(request: NextRequest) {
  return userRoute(request, (user, body) => updateMeFlow(user, body), { unavailable: "Your profile could not be saved.", readBody: true });
}
