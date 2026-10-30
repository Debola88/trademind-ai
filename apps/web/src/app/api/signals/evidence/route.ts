import { NextRequest, NextResponse } from "next/server";
import { getSignalEvidence } from "@trademind/api/lib/signal-log-store";
import { requireUser } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;

  try {
    const groups = await getSignalEvidence();
    return NextResponse.json(
      { groups },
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
