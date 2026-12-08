import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../../lib/server/admin-route";
import { copyStrategyFlow, strategyDetailFlow } from "../../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** A strategy in full (rules, versions, tests, live trades). The view is logged. */
export async function GET(request: NextRequest, context: Context) {
  const { id } = await context.params;
  return adminRoute(request, "strategies.view", (user) => strategyDetailFlow(user, id), { unavailable: "This strategy could not be loaded." });
}

/** { action: "copy" }: copies it into the admin's own strategies. */
export async function POST(request: NextRequest, context: Context) {
  const { id } = await context.params;
  return adminRoute(request, "strategies.copy", (user) => copyStrategyFlow(user, id), { unavailable: "The strategy could not be copied." });
}
