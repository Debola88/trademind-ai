import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../../lib/server/admin-route";
import { deleteUserFlow, userActionFlow, userDetailFlow } from "../../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** One user's full picture. */
export async function GET(request: NextRequest, context: Context) {
  const { id } = await context.params;
  return adminRoute(request, "users.view", () => userDetailFlow(id), { unavailable: "This account could not be loaded." });
}

/** One change to the account: { action, ... }; each action checks its own permission. */
export async function POST(request: NextRequest, context: Context) {
  const { id } = await context.params;
  return adminRoute(request, "users.view", (user, body) => userActionFlow(user, id, body), { unavailable: "That change could not be made.", readBody: true });
}

/** { confirmEmail }: permanently deletes the account. Owner only, with the authenticator code. */
export async function DELETE(request: NextRequest, context: Context) {
  const { id } = await context.params;
  return adminRoute(request, "users.delete", (user, body) => deleteUserFlow(user, id, body), { unavailable: "The account could not be deleted.", readBody: true, stepUp: true });
}
