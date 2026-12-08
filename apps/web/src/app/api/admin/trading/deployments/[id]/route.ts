import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../../../lib/server/admin-route";
import { pauseDeploymentFlow } from "../../../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** { reason }: pauses this running strategy; the owner is told why. */
export async function POST(request: NextRequest, context: Context) {
  const { id } = await context.params;
  return adminRoute(request, "trading.pause", (_user, body) => pauseDeploymentFlow(id, body), { unavailable: "It could not be paused.", readBody: true });
}
