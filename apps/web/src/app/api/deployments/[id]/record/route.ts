import { NextResponse, type NextRequest } from "next/server";
import { getPool } from "@trademind/api/lib/market-data-store";
import { realityGap, sealedTradeR } from "@trademind/shared/record/gap";
import { forwardTestInputs } from "@trademind/api/lib/strategy-runner/deployments-store";
import { ownerChain, ownerEntries, sealDeployment, verifyDeployment } from "@trademind/api/lib/record/store";
import { requireUser } from "../../../../../lib/server/http";
import { badId, isUuid, testerErrorResponse } from "../../../../../lib/server/tester-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

// Opening the record catches it up, which reads the deployment's history: at most once every 30 seconds each.
const lastCatchUp = new Map<string, number>();
const CATCH_UP_EVERY_MS = 30_000;

/**
 * The sealed track record of one of your running strategies: how many entries, the head hash, whether the chain
 * checks out, and the newest entries. `?download=1` gives the whole chain as JSON so it can be checked elsewhere.
 */
export async function GET(request: NextRequest, context: Context) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const { id } = await context.params;
  if (!isUuid(id)) return badId();
  try {
    const own = await getPool().query("SELECT 1 FROM strategy_deployments WHERE id = $1 AND user_id = $2", [id, auth.user.id]);
    if (own.rowCount === 0) return NextResponse.json({ error: "That strategy was not found." }, { status: 404 });
    // Catch up first, so the page never shows a record that is a few minutes behind what just happened.
    const nowMs = Date.now();
    if (nowMs - (lastCatchUp.get(id) ?? 0) >= CATCH_UP_EVERY_MS) {
      lastCatchUp.set(id, nowMs);
      if (lastCatchUp.size > 5000) lastCatchUp.clear();
      await sealDeployment(id).catch((error: unknown) => console.error("Could not seal a track record.", error));
    }
    const summary = await verifyDeployment(id);
    const download = request.nextUrl.searchParams.get("download") === "1";
    if (download) {
      const chain = await ownerChain(auth.user.id, id);
      return new NextResponse(JSON.stringify({ deploymentId: id, hashing: "sha256 of canonical JSON {d: deploymentId, n: seq, k: kind, s: sourceKey, p: payload, t: recordedAt, prev: prevHash}; first prev is 64 zeros", summary, entries: chain }, null, 2), {
        headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="corratrade-track-record-${id.slice(0, 8)}.json"`, "Cache-Control": "private, no-store" },
      });
    }
    const entries = await ownerEntries(auth.user.id, id, 50);
    // The gap uses only what is sealed. A chain that does not verify gets no number: a forged record must not look fine.
    const inputs = summary.check.ok ? await forwardTestInputs(auth.user.id, id) : null;
    const gap = summary.check.ok ? realityGap(inputs?.backtest ?? null, sealedTradeR(await ownerChain(auth.user.id, id))) : null;
    return NextResponse.json({ summary, entries, gap }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return testerErrorResponse(error, "The track record is temporarily unavailable.");
  }
}
