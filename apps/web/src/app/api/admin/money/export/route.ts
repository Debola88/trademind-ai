import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../../lib/server/admin-route";
import { paymentsExportFlow } from "../../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The whole ledger as CSV. Needs the export permission and a fresh authenticator code; recorded. */
export function POST(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  return adminRoute(request, "money.export", () => paymentsExportFlow(query), { unavailable: "The export could not be made.", stepUp: true });
}
