import OpenAI from "openai";
import { NextRequest, NextResponse } from "next/server";
import type { AiSignalAnalysis, AiSignalVerdict } from "@/lib/ai-signal-analysis";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const verdicts: AiSignalVerdict[] = [
  "Strong Buy",
  "Strong Sell",
  "Wait / Monitor",
  "Weak Buy",
  "Weak Sell",
];
const actions: AiSignalAnalysis["suggestedAction"][] = [
  "Wait",
  "Monitor",
  "Consider entry",
];

type SignalInput = {
  direction: "BUY" | "SELL" | "WAIT";
  dailyTrend: "Bullish" | "Bearish" | "Neutral";
  pullbackDetected: "Detected" | "Not detected" | "Not evaluated";
  entryConfirmation: "Confirmed" | "Waiting" | "Stale data" | "Not monitored";
  riskValidation: "Passed" | "Failed";
  rsi14: number;
  atr14: number;
  price: number;
  stop: number;
  target: number;
  ruleScore: number;
};

function isOneOf<T extends string>(
  value: unknown,
  choices: readonly T[],
): value is T {
  return typeof value === "string" && choices.includes(value as T);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function parseSignalInput(value: unknown): SignalInput | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const payload = value as Record<string, unknown>;
  if (
    !isOneOf(payload.direction, ["BUY", "SELL", "WAIT"]) ||
    !isOneOf(payload.dailyTrend, ["Bullish", "Bearish", "Neutral"]) ||
    !isOneOf(payload.pullbackDetected, ["Detected", "Not detected", "Not evaluated"]) ||
    !isOneOf(payload.entryConfirmation, ["Confirmed", "Waiting", "Stale data", "Not monitored"]) ||
    !isOneOf(payload.riskValidation, ["Passed", "Failed"]) ||
    !isFiniteNumber(payload.rsi14) ||
    !isFiniteNumber(payload.atr14) ||
    !isFiniteNumber(payload.price) ||
    !isFiniteNumber(payload.stop) ||
    !isFiniteNumber(payload.target) ||
    !isFiniteNumber(payload.ruleScore) ||
    payload.ruleScore < 0 ||
    payload.ruleScore > 100
  ) {
    return null;
  }

  return {
    direction: payload.direction,
    dailyTrend: payload.dailyTrend,
    pullbackDetected: payload.pullbackDetected,
    entryConfirmation: payload.entryConfirmation,
    riskValidation: payload.riskValidation,
    rsi14: payload.rsi14,
    atr14: payload.atr14,
    price: payload.price,
    stop: payload.stop,
    target: payload.target,
    ruleScore: payload.ruleScore,
  };
}

function parseModelResponse(content: string | null): Omit<AiSignalAnalysis, "source"> {
  if (!content) {
    throw new Error("OpenAI returned an empty signal review.");
  }

  const result: unknown = JSON.parse(content);
  if (!result || typeof result !== "object") {
    throw new Error("OpenAI returned an invalid signal review.");
  }
  const payload = result as Record<string, unknown>;
  if (
    !isOneOf(payload.verdict, verdicts) ||
    !isFiniteNumber(payload.confidenceScore) ||
    payload.confidenceScore < 0 ||
    payload.confidenceScore > 100 ||
    typeof payload.summary !== "string" ||
    !payload.summary.trim() ||
    payload.summary.length > 1200 ||
    !Array.isArray(payload.reasons) ||
    payload.reasons.length > 8 ||
    !payload.reasons.every(
      (reason) => typeof reason === "string" && reason.length <= 300,
    ) ||
    !Array.isArray(payload.riskFlags) ||
    payload.riskFlags.length > 8 ||
    !payload.riskFlags.every(
      (flag) => typeof flag === "string" && flag.length <= 300,
    ) ||
    !isOneOf(payload.suggestedAction, actions)
  ) {
    throw new Error("OpenAI returned an invalid signal review.");
  }

  return {
    verdict: payload.verdict,
    confidenceScore: Math.round(payload.confidenceScore),
    summary: payload.summary.trim(),
    reasons: payload.reasons.map((reason) => reason.trim()).filter(Boolean),
    riskFlags: payload.riskFlags.map((flag) => flag.trim()).filter(Boolean),
    suggestedAction: payload.suggestedAction,
  };
}

export async function POST(request: NextRequest) {
  try {
    if (!(await getAuthenticatedUser(request))) return unauthorizedResponse();
  } catch (error) {
    console.error("Unable to verify signal-analysis request session.", error);
    return NextResponse.json(
      { error: "Authentication is temporarily unavailable." },
      { status: 503 },
    );
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "OpenAI is not configured. Set OPENAI_API_KEY on the server." },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const signal = parseSignalInput(body);
  if (!signal) {
    return NextResponse.json(
      { error: "Signal analysis input is incomplete or invalid." },
      { status: 400 },
    );
  }

  try {
    const openai = new OpenAI({ apiKey });
    const completion = await openai.chat.completions.create(
      {
        model: process.env.OPENAI_MODEL || "gpt-4o-mini",
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "forex_signal_review",
            strict: true,
            schema: {
              type: "object",
              additionalProperties: false,
              required: [
                "verdict",
                "confidenceScore",
                "summary",
                "reasons",
                "riskFlags",
                "suggestedAction",
              ],
              properties: {
                verdict: { type: "string", enum: verdicts },
                confidenceScore: { type: "integer", minimum: 0, maximum: 100 },
                summary: { type: "string" },
                reasons: {
                  type: "array",
                  items: { type: "string" },
                },
                riskFlags: {
                  type: "array",
                  items: { type: "string" },
                },
                suggestedAction: { type: "string", enum: actions },
              },
            },
          },
        },
        messages: [
          {
            role: "system",
            content:
              "You are a cautious forex technical-analysis assistant. Review only the supplied historical indicator and rule evidence. Do not invent market data, claim certainty, or treat this as personalized financial advice. The confidenceScore is a qualitative model-review score, not a probability or forecast; ruleScore is a checklist score, also not a probability. A BUY or SELL is only a directional setup. Distinguish pullback conditions that failed from conditions that could not be evaluated due to missing data. Suggest Consider entry only when entryConfirmation is Confirmed using fresh monitoring candles and risk validation passed. If monitoring is stale or unavailable, do not imply entry confirmation. Consider entry is only a cautious review label and never an instruction or order.",
          },
          {
            role: "user",
            content: `Review this rule-generated signal context and return a concise, evidence-based assessment:\n${JSON.stringify(signal)}`,
          },
        ],
      },
      { signal: AbortSignal.timeout(20_000) },
    );
    const analysis = parseModelResponse(completion.choices[0]?.message.content ?? null);
    if (
      signal.direction === "WAIT" ||
      signal.riskValidation === "Failed" ||
      (signal.direction === "BUY" && analysis.verdict.includes("Sell")) ||
      (signal.direction === "SELL" && analysis.verdict.includes("Buy"))
    ) {
      analysis.verdict = "Wait / Monitor";
      analysis.suggestedAction = "Wait";
      analysis.riskFlags.push(
        "The model recommendation was constrained by a waiting signal, failed risk validation, or conflicting direction.",
      );
    } else if (signal.entryConfirmation !== "Confirmed") {
      analysis.suggestedAction = "Monitor";
      analysis.riskFlags.push(
        signal.entryConfirmation === "Stale data"
          ? "Monitoring candles are stale; this directional setup is not a confirmed entry."
          : signal.entryConfirmation === "Not monitored"
            ? "Entry confirmation is not monitored for this signal."
            : "Fresh monitoring data has not confirmed price inside the entry zone.",
      );
    } else if (
      analysis.suggestedAction === "Consider entry" &&
      !["Strong Buy", "Strong Sell"].includes(analysis.verdict)
    ) {
      analysis.suggestedAction = "Monitor";
    }

    return NextResponse.json({ ...analysis, source: "openai" satisfies AiSignalAnalysis["source"] });
  } catch (error) {
    console.error("OpenAI signal analysis failed.", error);
    return NextResponse.json(
      { error: "The OpenAI signal review is temporarily unavailable." },
      { status: 502 },
    );
  }
}
