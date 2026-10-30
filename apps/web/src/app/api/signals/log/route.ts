import { NextRequest, NextResponse } from "next/server";
import {
  recordSignalLog,
  type SignalLogRecord,
} from "@trademind/api/lib/signal-log-store";
import { requireUser, readJson } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const symbols = ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"] as const;
const grades = ["A", "B", "C", "D"] as const;

function isFinitePositive(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

export async function POST(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;

  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  const body = parsed.body;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Signal log input is invalid." }, { status: 400 });
  }
  const value = body as Record<string, unknown>;
  const symbol = value.symbol;
  const direction = value.direction;
  const strategyName = value.strategyName;
  const entryTimeframe = value.entryTimeframe;
  const signalTime = value.signalTime;
  const signalKey = value.signalKey;
  const ruleScore = value.ruleScore;
  const ruleGrade = value.ruleGrade;
  const entry = value.entry;
  const stop = value.stop;
  const target = value.target;
  const setup = value.setup;
  const signalTimestamp =
    typeof signalTime === "string" ? Date.parse(signalTime) : Number.NaN;

  if (
    typeof symbol !== "string" ||
    !symbols.includes(symbol as (typeof symbols)[number]) ||
    (direction !== "BUY" && direction !== "SELL") ||
    (strategyName !== "Trend Pullback" && strategyName !== "Trend Trading") ||
    (entryTimeframe !== "H1" && entryTimeframe !== "H4") ||
    typeof signalTime !== "string" ||
    typeof signalKey !== "string" ||
    !Number.isFinite(signalTimestamp) ||
    signalTimestamp > Date.now() ||
    signalKey !== `${symbol}|${entryTimeframe}|${signalTimestamp}` ||
    typeof ruleScore !== "number" ||
    !Number.isInteger(ruleScore) ||
    ruleScore < 0 ||
    ruleScore > 100 ||
    typeof ruleGrade !== "string" ||
    !grades.includes(ruleGrade as (typeof grades)[number]) ||
    !isFinitePositive(entry) ||
    !isFinitePositive(stop) ||
    !isFinitePositive(target) ||
    !setup ||
    typeof setup !== "object" ||
    Array.isArray(setup)
  ) {
    return NextResponse.json(
      { error: "Signal log input is incomplete or invalid." },
      { status: 400 },
    );
  }
  if (
    (direction === "BUY" && !(stop < entry && target > entry)) ||
    (direction === "SELL" && !(stop > entry && target < entry))
  ) {
    return NextResponse.json(
      { error: "Signal stop and target must be on the correct side of entry." },
      { status: 400 },
    );
  }

  const durationMs = entryTimeframe === "H4" ? 4 * 60 * 60 * 1000 : 60 * 60 * 1000;
  const record: SignalLogRecord = {
    signalKey,
    symbol: symbol as SignalLogRecord["symbol"],
    direction,
    strategyName,
    entryTimeframe,
    signalTime,
    expiresAt: new Date(signalTimestamp + durationMs + 12 * 60 * 60 * 1000).toISOString(),
    entry,
    stop,
    target,
    ruleScore,
    ruleGrade: ruleGrade as SignalLogRecord["ruleGrade"],
    setup: setup as Record<string, unknown>,
  };

  try {
    await recordSignalLog(record);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Unable to record the signal outcome candidate.", error);
    return NextResponse.json(
      { error: "The signal could not be recorded for outcome tracking." },
      { status: 503 },
    );
  }
}
