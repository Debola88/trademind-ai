import { type NextRequest } from "next/server";
import { verifyStrategyFlow } from "../../../../../../lib/server/admin-flows";
import { adminRoute } from "../../../../../../lib/server/admin-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// The test is run again on the server, for up to 40 seconds.
export const maxDuration = 60;

type Context = { params: Promise<{ id: string }> };

/** Runs the strategy's latest test again on the server; answers with the verified numbers. */
export async function POST(request: NextRequest, context: Context) {
  const { id } = await context.params;
  return adminRoute(request, "strategies.view", () => verifyStrategyFlow(id), { unavailable: "The test could not be verified right now." });
}
