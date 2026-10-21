import { NextResponse } from "next/server";
import { analyzeSignalWithAi, normalizeAiVerdict } from "@/lib/ai-signal-analysis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getNumber(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== "object") {
      throw new Error("Signal analysis input is required.");
    }

    const payload = body as Record<string, unknown>;
    const directionValue = payload.direction;
    const direction =
      directionValue === "BUY" || directionValue === "SELL" || directionValue === "WAIT"
        ? directionValue
        : "WAIT";

    const dailyTrend =
      payload.dailyTrend === "Bullish" || payload.dailyTrend === "Bearish" || payload.dailyTrend === "Neutral"
        ? payload.dailyTrend
        : "Neutral";

    const pullbackDetected =
      payload.pullbackDetected === "Detected" || payload.pullbackDetected === "Not detected"
        ? payload.pullbackDetected
        : "Not detected";

    const entryConfirmation =
      payload.entryConfirmation === "Confirmed" || payload.entryConfirmation === "Waiting"
        ? payload.entryConfirmation
        : "Waiting";

    const riskValidation =
      payload.riskValidation === "Passed" || payload.riskValidation === "Failed"
        ? payload.riskValidation
        : "Failed";

    const primaryAnalysis = analyzeSignalWithAi({
      direction,
      dailyTrend,
      pullbackDetected,
      entryConfirmation,
      riskValidation,
      rsi14: getNumber(payload.rsi14, 50),
      atr14: getNumber(payload.atr14, 0),
      price: getNumber(payload.price, 0),
      stop: getNumber(payload.stop, 0),
      target: getNumber(payload.target, 0),
      confidenceScore: getNumber(payload.confidenceScore, 50),
    });

    const verdict = normalizeAiVerdict(primaryAnalysis.verdict);

    return NextResponse.json({
      verdict,
      confidenceScore: primaryAnalysis.confidenceScore,
      summary: primaryAnalysis.summary,
      reasons: primaryAnalysis.reasons,
      riskFlags: primaryAnalysis.riskFlags,
      suggestedAction: primaryAnalysis.suggestedAction,
    });
  } catch (error) {
    console.error("AI signal analysis failed.", error);
    return NextResponse.json(
      {
        verdict: "Wait / Monitor",
        confidenceScore: 45,
        summary:
          "The AI review encountered a fallback condition and is keeping the setup conservative until the rule set and market data are confirmed.",
        reasons: [
          "The analysis layer could not fully score the setup.",
          "The trading engine remains the final source of truth.",
        ],
        riskFlags: ["AI review deferred due to incomplete signal context."],
        suggestedAction: "Wait",
      },
      { status: 200 },
    );
  }
}
