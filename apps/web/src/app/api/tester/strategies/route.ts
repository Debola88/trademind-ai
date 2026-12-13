import { NextRequest, NextResponse } from "next/server";
import { getEntitlements } from "@trademind/api/lib/entitlements";
import { createStrategy, listStrategies, lockedStrategyIds } from "@trademind/api/lib/tester-store";
import { presetPlanBlock } from "@trademind/shared/strategy-dsl/pro-presets";
import { withPlanLock, withProLock } from "../../../../lib/server/pro-lock";
import { readJson, requireUser } from "../../../../lib/server/http";
import { testerErrorResponse } from "../../../../lib/server/tester-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  try {
    const { limits, planId } = getEntitlements(auth.user);
    const [saved, locked] = await Promise.all([listStrategies(auth.user.id), lockedStrategyIds(auth.user.id, limits.savedStrategies)]);
    const strategies = saved.map((strategy) => withPlanLock(withProLock(strategy, planId), locked, limits.savedStrategies));
    return NextResponse.json(
      { strategies, limit: limits.savedStrategies },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return testerErrorResponse(error, "Saved strategies are temporarily unavailable.");
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  const body = parsed.body as { definition?: unknown } | null;
  if (!body || typeof body !== "object" || !("definition" in body)) {
    return NextResponse.json({ error: "A strategy definition is required." }, { status: 400 });
  }
  try {
    const { limits, planId } = getEntitlements(auth.user);
    const proOnly = presetPlanBlock(planId, body.definition);
    if (proOnly) return NextResponse.json({ error: proOnly, code: "PRO_PRESET" }, { status: 403 });
    const strategy = await createStrategy(auth.user.id, body.definition, limits.savedStrategies);
    return NextResponse.json({ strategy }, { status: 201 });
  } catch (error) {
    return testerErrorResponse(error, "The strategy could not be saved.");
  }
}
