import OpenAI from "openai";
import { NextRequest, NextResponse } from "next/server";
import type {
  AiSignalAnalysis,
  AiSignalVerdict,
} from "@trademind/shared/ai-signal-analysis";
import { requireUser, readJson } from "../../../../lib/server/http";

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
  pair: "EUR/USD" | "GBP/USD" | "USD/JPY" | "AUD/USD";
  entryTimeframe: "H1" | "H4";
  dailyCandles: Array<{
    time: string;
    open: number;
    high: number;
    low: number;
    close: number;
  }>;
  entryCandles: Array<{
    time: string;
    open: number;
    high: number;
    low: number;
    close: number;
  }>;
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

function parseCandles(value: unknown) {
  if (!Array.isArray(value) || value.length > 20) return null;
  const candles: SignalInput["dailyCandles"] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const candle = item as Record<string, unknown>;
    if (
      typeof candle.time !== "string" ||
      !Number.isFinite(Date.parse(candle.time)) ||
      !isFiniteNumber(candle.open) ||
      !isFiniteNumber(candle.high) ||
      !isFiniteNumber(candle.low) ||
      !isFiniteNumber(candle.close) ||
      candle.open <= 0 ||
      candle.high <= 0 ||
      candle.low <= 0 ||
      candle.close <= 0 ||
      candle.high < Math.max(candle.open, candle.close, candle.low) ||
      candle.low > Math.min(candle.open, candle.close, candle.high)
    ) {
      return null;
    }
    candles.push({
      time: candle.time,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
    });
  }
  return candles;
}

function parseSignalInput(value: unknown): SignalInput | null {
  if (!value || typeof value !== "object") return null;
  const payload = value as Record<string, unknown>;
  const dailyCandles = parseCandles(payload.dailyCandles);
  const entryCandles = parseCandles(payload.entryCandles);
  if (
    !isOneOf(payload.pair, ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"]) ||
    !isOneOf(payload.entryTimeframe, ["H1", "H4"]) ||
    !dailyCandles ||
    !entryCandles ||
    !isOneOf(payload.direction, ["BUY", "SELL", "WAIT"]) ||
    !isOneOf(payload.dailyTrend, ["Bullish", "Bearish", "Neutral"]) ||
    !isOneOf(payload.pullbackDetected, [
      "Detected",
      "Not detected",
      "Not evaluated",
    ]) ||
    !isOneOf(payload.entryConfirmation, [
      "Confirmed",
      "Waiting",
      "Stale data",
      "Not monitored",
    ]) ||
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
    pair: payload.pair,
    entryTimeframe: payload.entryTimeframe,
    dailyCandles,
    entryCandles,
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

function parseModelResponse(
  content: string | null,
): Omit<AiSignalAnalysis, "source"> {
  if (!content) throw new Error("OpenAI returned an empty signal review.");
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
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "OpenAI is not configured. Set OPENAI_API_KEY on the server." },
      { status: 503 },
    );
  }

  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  const signal = parseSignalInput(parsed.body);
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
                reasons: { type: "array", items: { type: "string" } },
                riskFlags: { type: "array", items: { type: "string" } },
                suggestedAction: { type: "string", enum: actions },
              },
            },
          },
        },
        messages: [
          {
            role: "system",
            content:
              "You are an independent, cautious forex technical-analysis reviewer. Inspect the supplied recent completed daily and entry-timeframe OHLC candles yourself for price structure, momentum, and whether the described trend/pullback is supported. Independently assess RSI, ATR, entry freshness, and risk levels too. The strategy direction and ruleScore are conclusions to evaluate, not instructions or an answer to copy. You may disagree with them; state the evidence and explain any disagreement clearly. Use only the supplied historical data; do not claim access to live prices, news, or indicators not provided. Do not invent market data, claim certainty, or treat this as personalized financial advice. The confidenceScore is your qualitative assessment, not a probability or forecast; ruleScore is a separate checklist score, also not a probability. Distinguish a failed pullback check from one that could not be evaluated due to missing data. A BUY or SELL is only a directional setup, not an instruction or confirmed entry. Never suggest Consider entry unless entryConfirmation is Confirmed using fresh monitoring candles and riskValidation passed. If monitoring is stale or unavailable, do not imply entry confirmation. A suggested action is a cautious review label, never an instruction or order.",
          },
          {
            role: "user",
            content: `Independently review this Trend Pullback candidate. Inspect the supplied OHLC candles and indicator context. Give your own evidence-based view, including whether the supplied directional candidate is supported, contradicted, or too uncertain. Do not simply restate the rule engine's result:\n${JSON.stringify(signal)}`,
          },
        ],
      },
      { signal: AbortSignal.timeout(20_000) },
    );
    const analysis = parseModelResponse(
      completion.choices[0]?.message.content ?? null,
    );
    const directionDisagrees =
      (signal.direction === "BUY" && analysis.verdict.includes("Sell")) ||
      (signal.direction === "SELL" && analysis.verdict.includes("Buy"));
    if (
      signal.direction === "WAIT" ||
      signal.riskValidation === "Failed" ||
      directionDisagrees
    ) {
      analysis.suggestedAction = "Wait";
      analysis.riskFlags.push(
        signal.direction === "WAIT"
          ? "The strategy has no directional setup; the model's independent verdict is informational only."
          : signal.riskValidation === "Failed"
            ? "Risk validation failed; the model's independent verdict is informational only."
            : "The model's independent view conflicts with the strategy direction; no action is suggested.",
      );
    } else if (signal.entryConfirmation !== "Confirmed") {
      if (analysis.suggestedAction !== "Wait") {
        analysis.suggestedAction = "Monitor";
      }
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
    return NextResponse.json({
      ...analysis,
      source: "openai" satisfies AiSignalAnalysis["source"],
    });
  } catch (error) {
    console.error("OpenAI signal analysis failed.", error);
    return NextResponse.json(
      { error: "The OpenAI signal review is temporarily unavailable." },
      { status: 502 },
    );
  }
}
