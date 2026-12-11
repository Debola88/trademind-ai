import type { NextRequest } from "next/server";
import { userRoute } from "../../../../../lib/server/route";
import { disconnectFlow, recheckMarketsFlow, updateConnectionFlow } from "../../../../../lib/server/broker-flows";
import { badId, isUuid } from "../../../../../lib/server/tester-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Checking markets again quotes each candidate symbol at the broker.
export const maxDuration = 60;

type Context = { params: Promise<{ id: string }> };

/** Matches the account's markets again and saves them; answers with what changed. */
export async function POST(request: NextRequest, context: Context) {
  const { id } = await context.params;
  if (!isUuid(id)) return badId();
  return userRoute(request, (user) => recheckMarketsFlow(user, id), { unavailable: "The markets could not be checked." });
}

/** { symbolMap }: correct which broker symbol a market uses. */
export async function PATCH(request: NextRequest, context: Context) {
  const { id } = await context.params;
  if (!isUuid(id)) return badId();
  return userRoute(request, (user, body) => updateConnectionFlow(user, id, body), { unavailable: "The change could not be saved.", readBody: true });
}

/** Disconnects: credentials are erased and strategies on it are paused. */
export async function DELETE(request: NextRequest, context: Context) {
  const { id } = await context.params;
  if (!isUuid(id)) return badId();
  return userRoute(request, (user) => disconnectFlow(user, id), { unavailable: "The connection could not be removed." });
}
