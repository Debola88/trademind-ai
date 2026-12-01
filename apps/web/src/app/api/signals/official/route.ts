import type { NextRequest } from "next/server";
import { officialSignalsFlow } from "@/lib/server/official-signals-flows";
import { userRoute } from "@/lib/server/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The official strategy's current signals for the four FX pairs. */
export function GET(request: NextRequest) {
  return userRoute(request, () => officialSignalsFlow(request.nextUrl.searchParams), { unavailable: "Signals are temporarily unavailable." });
}
