import { NextResponse, type NextRequest } from "next/server";
import { userRoute } from "../../../../../lib/server/route";
import { cancelMetaTraderFlow, finishMetaTraderFlow, metaTraderStatusFlow } from "../../../../../lib/server/broker-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const maxDuration = 60;

type Context = { params: Promise<{ id: string }> };

/** MetaApi account ids are short tokens of letters, digits and dashes. */
const validId = (id: string) => /^[A-Za-z0-9-]{8,64}$/.test(id);
const badId = () => NextResponse.json({ error: "That account was not found." }, { status: 404 });

/** Where the account being connected is: deploying, connecting, or ready. */
export async function GET(request: NextRequest, context: Context) {
  const { id } = await context.params;
  if (!validId(id)) return badId();
  return userRoute(request, (user) => metaTraderStatusFlow(user, id), { unavailable: "The account's status could not be read." });
}

/** { environment, directoryId? }: finishes connecting a ready account. */
export async function POST(request: NextRequest, context: Context) {
  const { id } = await context.params;
  if (!validId(id)) return badId();
  return userRoute(request, (user, body) => finishMetaTraderFlow(user, id, body), { unavailable: "The account could not be connected.", readBody: true });
}

/** The trader gave up before finishing: the account is removed at MetaApi. */
export async function DELETE(request: NextRequest, context: Context) {
  const { id } = await context.params;
  if (!validId(id)) return badId();
  return userRoute(request, (user) => cancelMetaTraderFlow(user, id), { unavailable: "The account could not be removed." });
}
