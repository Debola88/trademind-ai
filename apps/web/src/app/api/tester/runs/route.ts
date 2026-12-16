import { NextRequest, NextResponse } from "next/server";
import { getEntitlements } from "@trademind/api/lib/entitlements";
import { listRuns, lockedStrategyIds, monthlyRunCount, startRun, versionsTried } from "@trademind/api/lib/tester-store";
import { validateStrategy } from "@trademind/shared/strategy-dsl/schema";
import { cannotTrade, describeLintPath, lintStrategy } from "@trademind/shared/strategy-dsl/lint";
import { presetPlanBlock } from "@trademind/shared/strategy-dsl/pro-presets";
import { authorizeStrategy } from "@trademind/shared/tester/entitlements";
import { readJson, requireUser } from "../../../../lib/server/http";
import { isUuid, testerErrorResponse } from "../../../../lib/server/tester-http";
import { marketAccessFor } from "../../../../lib/server/market-access";
import { planLockMessage } from "../../../../lib/server/pro-lock";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Run history plus this month's test usage. */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  try {
    const { limits, planId } = getEntitlements(auth.user);
    const [runs, used] = await Promise.all([listRuns(auth.user.id, 50), monthlyRunCount(auth.user.id)]);
    return NextResponse.json(
      { runs, usage: { used, limit: limits.testsPerMonth, planId, planLabel: limits.label } },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return testerErrorResponse(error, "Test history is temporarily unavailable.");
  }
}

/**
 * Registers a test. Nothing is computed here: this checks the rules, the plan
 * and the monthly limit, and returns the run id the browser needs to download
 * candles.
 */
export async function POST(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  const body = parsed.body as {
    definition?: unknown;
    pairs?: unknown;
    testDays?: unknown;
    strategyId?: unknown;
    check?: unknown;
  } | null;
  if (!body || typeof body !== "object" || !Array.isArray(body.pairs) || typeof body.testDays !== "number") {
    return NextResponse.json({ error: "definition, pairs and testDays are required." }, { status: 400 });
  }
  const pairs = body.pairs.filter((pair): pair is string => typeof pair === "string");
  if (pairs.length !== body.pairs.length) {
    return NextResponse.json({ error: "pairs must be a list of market symbols." }, { status: 400 });
  }
  const strategyId = body.strategyId === undefined || body.strategyId === null ? null : String(body.strategyId);
  if (strategyId !== null && !isUuid(strategyId)) {
    return NextResponse.json({ error: "That strategy id is not valid." }, { status: 400 });
  }

  const checked = validateStrategy(body.definition, { crossMarket: true });
  if (!checked.valid) {
    const first = checked.errors.slice(0, 3).map((item) => `${item.path || "strategy"}: ${item.message}`);
    return NextResponse.json({ error: `Invalid strategy definition. ${first.join(" ")}` }, { status: 400 });
  }
  // Rules that can never fire would spend a test (and a month's allowance) on a certain "no trades".
  const lint = lintStrategy(checked.definition);
  if (cannotTrade(lint)) {
    const first = lint.findings.filter((item) => item.level === "never").slice(0, 2).map((item) => `${describeLintPath(item.path)}: ${item.message}`);
    return NextResponse.json({ error: `These rules can never open a trade. ${first.join(" ")}`, code: "RULES_NEVER_TRADE" }, { status: 400 });
  }
  const { limits, planId } = getEntitlements(auth.user);
  const proOnly = presetPlanBlock(planId, checked.definition);
  if (proOnly) return NextResponse.json({ error: proOnly, code: "PRO_PRESET" }, { status: 403 });
  const check = body.check === "costs" ? "costs" : body.check === "grid" ? "grid" : null;
  if (body.check !== undefined && body.check !== null && !check) {
    return NextResponse.json({ error: "Unknown check." }, { status: 400 });
  }
  if (check === "costs" && !limits.robustnessCheck) {
    return NextResponse.json({ error: "The overfit check is part of Pro." }, { status: 403 });
  }
  if (check === "grid" && !limits.stabilityMap) {
    return NextResponse.json({ error: "The stability map is part of Pro." }, { status: 403 });
  }
  const allowed = authorizeStrategy(limits, checked.definition, pairs);
  if (!allowed.ok) return NextResponse.json({ error: allowed.message }, { status: allowed.status });

  try {
    if (strategyId && (await lockedStrategyIds(auth.user.id, limits.savedStrategies)).has(strategyId)) {
      return NextResponse.json({ error: planLockMessage(limits.savedStrategies), code: "PLAN_LOCKED" }, { status: 403 });
    }
    const access = await marketAccessFor(auth.user.id, pairs);
    if (!access.ok) {
      return NextResponse.json({ error: access.message, code: access.code }, { status: access.status });
    }
    const started = await startRun({
      userId: auth.user.id,
      definition: checked.definition,
      pairs,
      settings: check ? { testDays: body.testDays, check } : { testDays: body.testDays },
      testsPerMonth: limits.testsPerMonth,
      strategyId,
    });
    if (check) {
      const meta = (checked.definition as { meta?: { name?: unknown } }).meta;
      const tried = await versionsTried(auth.user.id, { strategyId, name: typeof meta?.name === "string" ? meta.name : null });
      return NextResponse.json({ ...started, versionsTried: tried }, { status: 201 });
    }
    return NextResponse.json(started, { status: 201 });
  } catch (error) {
    return testerErrorResponse(error, "The test could not be started.");
  }
}
