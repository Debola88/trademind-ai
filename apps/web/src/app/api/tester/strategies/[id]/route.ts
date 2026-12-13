import { NextRequest, NextResponse } from "next/server";
import { deleteStrategy, getStrategy, lockedStrategyIds, updateStrategy } from "@trademind/api/lib/tester-store";
import { getEntitlements } from "@trademind/api/lib/entitlements";
import { presetPlanBlock } from "@trademind/shared/strategy-dsl/pro-presets";
import { readJson, requireUser } from "../../../../../lib/server/http";
import { planLockMessage } from "../../../../../lib/server/pro-lock";
import { badId, isUuid, testerErrorResponse } from "../../../../../lib/server/tester-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };
const notFound = () => NextResponse.json({ error: "Strategy not found." }, { status: 404 });

export async function GET(request: NextRequest, context: Context) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const { id } = await context.params;
  if (!isUuid(id)) return badId();
  try {
    const strategy = await getStrategy(auth.user.id, id);
    if (!strategy) return notFound();
    const allowance = getEntitlements(auth.user).limits.savedStrategies;
    if ((await lockedStrategyIds(auth.user.id, allowance)).has(id)) {
      return NextResponse.json({ error: planLockMessage(allowance), code: "PLAN_LOCKED" }, { status: 403 });
    }
    const proOnly = presetPlanBlock(getEntitlements(auth.user).planId, strategy.definition);
    if (proOnly) return NextResponse.json({ error: proOnly, code: "PRO_PRESET" }, { status: 403 });
    return NextResponse.json({ strategy });
  } catch (error) {
    return testerErrorResponse(error, "The strategy is temporarily unavailable.");
  }
}

export async function PUT(request: NextRequest, context: Context) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const { id } = await context.params;
  if (!isUuid(id)) return badId();
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  const body = parsed.body as { definition?: unknown } | null;
  if (!body || typeof body !== "object" || !("definition" in body)) {
    return NextResponse.json({ error: "A strategy definition is required." }, { status: 400 });
  }
  const proOnly = presetPlanBlock(getEntitlements(auth.user).planId, body.definition);
  if (proOnly) return NextResponse.json({ error: proOnly, code: "PRO_PRESET" }, { status: 403 });
  try {
    const allowance = getEntitlements(auth.user).limits.savedStrategies;
    if ((await lockedStrategyIds(auth.user.id, allowance)).has(id)) {
      return NextResponse.json({ error: planLockMessage(allowance), code: "PLAN_LOCKED" }, { status: 403 });
    }
    const strategy = await updateStrategy(auth.user.id, id, body.definition);
    return strategy ? NextResponse.json({ strategy }) : notFound();
  } catch (error) {
    return testerErrorResponse(error, "The strategy could not be updated.");
  }
}

export async function DELETE(request: NextRequest, context: Context) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const { id } = await context.params;
  if (!isUuid(id)) return badId();
  try {
    return (await deleteStrategy(auth.user.id, id)) ? NextResponse.json({ success: true }) : notFound();
  } catch (error) {
    return testerErrorResponse(error, "The strategy could not be deleted.");
  }
}
