import { NextRequest, NextResponse } from "next/server";
import {
  getLiveGoLiveStatus,
  getSignalEvidence,
} from "@trademind/api/lib/signal-log-store";
import { requireUser } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;

  try {
    const [groups, liveGate] = await Promise.all([
      getSignalEvidence(),
      getLiveGoLiveStatus(),
    ]);
    return NextResponse.json(
      { groups, liveGate },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("Unable to load measured signal evidence.", error);
    return NextResponse.json(
      { error: "Measured signal outcomes are unavailable." },
      { status: 503 },
    );
  }
}
