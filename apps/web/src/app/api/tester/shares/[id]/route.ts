import type { NextRequest } from "next/server";
import { userRoute } from "../../../../../lib/server/route";
import { revokeShareFlow } from "../../../../../lib/server/shared-report-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Switches a shared report's public link off. */
export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return userRoute(request, (user) => revokeShareFlow(user, id), { unavailable: "The link could not be switched off." });
}
