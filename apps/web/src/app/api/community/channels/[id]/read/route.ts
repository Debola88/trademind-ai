import type { NextRequest } from "next/server";
import { userRoute } from "../../../../../../lib/server/route";
import { readFlow } from "../../../../../../lib/server/community-flows";
import { badId, isUuid } from "../../../../../../lib/server/tester-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: Context) {
  const { id } = await context.params;
  if (!isUuid(id)) return badId();
  return userRoute(request, (user) => readFlow(user, id), { unavailable: "Could not mark as read." });
}
