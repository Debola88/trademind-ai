import type { NextRequest } from "next/server";
import { userRoute } from "../../../../../lib/server/route";
import { messageActionFlow } from "../../../../../lib/server/community-flows";
import { badId, isUuid } from "../../../../../lib/server/tester-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** { action: "edit" | "delete" | "report" | "copy", ... } */
export async function POST(request: NextRequest, context: Context) {
  const { id } = await context.params;
  if (!isUuid(id)) return badId();
  return userRoute(request, (user, body) => messageActionFlow(user, id, body), { unavailable: "That could not be done right now.", readBody: true });
}
