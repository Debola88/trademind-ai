import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { orderActionFlow } from "../../../../lib/server/broker-flows";
import { badId, isUuid } from "../../../../lib/server/tester-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const maxDuration = 60;

type Context = { params: Promise<{ id: string }> };

/** { action: "approve" | "reject" | "close" } */
export async function POST(request: NextRequest, context: Context) {
  const { id } = await context.params;
  if (!isUuid(id)) return badId();
  return userRoute(request, (user, body) => orderActionFlow(user, id, body), { unavailable: "The order could not be updated.", readBody: true });
}
