import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../../../lib/server/admin-route";
import { userExportFlow } from "../../../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** Everything held about this account, before deleting it. Owner only, with the authenticator code. */
export async function POST(request: NextRequest, context: Context) {
  const { id } = await context.params;
  return adminRoute(request, "users.delete", () => userExportFlow(id), { unavailable: "The data could not be exported.", stepUp: true });
}
