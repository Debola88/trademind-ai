import OpenAI from "openai";
import { getInstrument, isInstrumentSymbol } from "@trademind/shared/instruments/registry";
import { NextRequest, NextResponse } from "next/server";
import type {
  AiSignalAnalysis,
  AiSignalRequest,
  AiSignalVerdict,
} from "@trademind/shared/ai-signal-analysis";
import {
  getCandles,
  type MarketSymbol,
  type MarketTimeframe,
} from "@trademind/api/lib/market-data-store";
import { updateSignalAiVerdict } from "@trademind/api/lib/signal-log-store";
import {
  assessMarketDataFreshness,
  type MarketTimeframe as FreshnessTimeframe,
} from "@trademind/shared/market-data-freshness";
import {
  evaluateTradePlanWindow,
  filterClosedCandles,
} from "@trademind/shared/trade-plan-window";
import { requireUser, readJson } from "../../../../lib/server/http";
import { isEnabled } from "@trademind/shared/flags";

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

function isOneOf<T extends string>(
  value: unknown,
  choices: readonly T[],
): value is T {
  return typeof value === "string" && choices.includes(value as T);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function parseCandles(value: unknown, maximum: number) {
  if (!Array.isArray(value) || value.length > maximum) return null;
  const candles: AiSignalRequest["dailyCandles"] = [];
  let previousTime = Number.NEGATIVE_INFINITY;
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const candle = item as Record<string, unknown>;
    if (
      typeof candle.time !== "string" ||
      !Number.isFinite(Date.parse(candle.time)) ||
      Date.parse(candle.time) <= previousTime ||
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
    previousTime = Date.parse(candle.time);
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

function parseSignalInput(value: unknown): AiSignalRequest | null {
  if (!value || typeof value !== "object") return null;
  const payload = value as Record<string, unknown>;
  const signalKey = payload.signalKey;
  const dailyCandles = parseCandles(payload.dailyCandles, 60);
  const entryCandles = parseCandles(payload.entryCandles, 100);
  const monitoringCandles = parseCandles(payload.monitoringCandles, 20);
  const entryStatus = payload.entryStatus;
  const signalTime = payload.signalTime;
  const signalTimestamp =
    typeof signalTime === "string" ? Date.parse(signalTime) : Number.NaN;
  if (
    typeof signalKey !== "string" ||
    typeof signalTime !== "string" ||
    !Number.isFinite(signalTimestamp) ||
    !isOneOf(payload.strategyName, ["Trend Pullback", "Trend Trading"]) ||
    !isInstrumentSymbol(payload.pair) ||
    !isOneOf(payload.entryTimeframe, ["H1", "H4"]) ||
    signalKey !==
      `${payload.pair}|${payload.entryTimeframe}|${signalTimestamp}` ||
    !isOneOf(payload.ruleGrade, ["A", "B", "C", "D"]) ||
    !dailyCandles ||
    !entryCandles ||
    !monitoringCandles ||
    !(
      entryStatus === null ||
      isOneOf(entryStatus, [
        "UPCOMING",
        "MONITORING",
        "STALE",
        "READY",
        "MISSED",
        "INVALIDATED",
        "EXPIRED",
      ])
    ) ||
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
    (payload.entryMin !== null && !isFiniteNumber(payload.entryMin)) ||
    (payload.entryMax !== null && !isFiniteNumber(payload.entryMax)) ||
    (payload.entryMin !== null && payload.entryMin <= 0) ||
    (payload.entryMax !== null && payload.entryMax <= 0) ||
    (payload.entryMin !== null &&
      payload.entryMax !== null &&
      payload.entryMin > payload.entryMax) ||
    !isFiniteNumber(payload.rsi14) ||
    !isFiniteNumber(payload.atr14) ||
    payload.atr14 < 0 ||
    payload.rsi14 < 0 ||
    payload.rsi14 > 100 ||
    (payload.stochasticK !== null &&
      (!isFiniteNumber(payload.stochasticK) ||
        payload.stochasticK < 0 ||
        payload.stochasticK > 100)) ||
    (payload.stochasticD !== null &&
      (!isFiniteNumber(payload.stochasticD) ||
        payload.stochasticD < 0 ||
        payload.stochasticD > 100)) ||
    !isFiniteNumber(payload.price) ||
    !isFiniteNumber(payload.stop) ||
    !isFiniteNumber(payload.target) ||
    !isFiniteNumber(payload.ruleScore) ||
    payload.ruleScore < 0 ||
    payload.ruleScore > 100 ||
    payload.price <= 0 ||
    payload.stop <= 0 ||
    payload.target <= 0
  ) {
    return null;
  }

  return {
    signalKey,
    signalTime,
    strategyName: payload.strategyName,
    pair: payload.pair,
    entryTimeframe: payload.entryTimeframe,
    ruleGrade: payload.ruleGrade,
    dailyCandles,
    entryCandles,
    monitoringCandles,
    direction: payload.direction,
    dailyTrend: payload.dailyTrend,
    pullbackDetected: payload.pullbackDetected,
    entryConfirmation: payload.entryConfirmation,
    entryStatus,
    entryMin: payload.entryMin,
    entryMax: payload.entryMax,
    riskValidation: payload.riskValidation,
    rsi14: payload.rsi14,
    atr14: payload.atr14,
    stochasticK: payload.stochasticK,
    stochasticD: payload.stochasticD,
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
    !isOneOf(payload.suggestedAction, actions) ||
    !isOneOf(payload.entryTiming, [
      "Entry zone currently confirmed",
      "Wait for entry-zone confirmation",
      "No trade",
    ]) ||
    (payload.suggestedEntry !== null && !isFiniteNumber(payload.suggestedEntry)) ||
    (payload.suggestedStopLoss !== null && !isFiniteNumber(payload.suggestedStopLoss)) ||
    (payload.suggestedTakeProfit !== null && !isFiniteNumber(payload.suggestedTakeProfit))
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
    entryTiming: payload.entryTiming,
    suggestedEntry: payload.suggestedEntry,
    suggestedStopLoss: payload.suggestedStopLoss,
    suggestedTakeProfit: payload.suggestedTakeProfit,
  };
}

export async function POST(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  // Switched off (the default): no AI model is called, so no tokens are spent.
  if (!isEnabled("aiReviews")) return NextResponse.json({ error: "AI reviews are switched off." }, { status: 404 });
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

  const entryTimeframe: MarketTimeframe =
    signal.entryTimeframe === "H4" ? "4h" : "1h";
  let freshnessData: Array<{
    timeframe: MarketTimeframe;
    candles: Awaited<ReturnType<typeof getCandles>>["candles"];
    fetchedAt: string | null;
  }>;
  try {
    const [daily, entry, monitoring] = await Promise.all([
      getCandles({
        symbol: signal.pair as MarketSymbol,
        timeframe: "1day",
        limit: 60,
      }),
      getCandles({
        symbol: signal.pair as MarketSymbol,
        timeframe: entryTimeframe,
        limit: 100,
      }),
      getCandles({
        symbol: signal.pair as MarketSymbol,
        timeframe: "15min",
        limit: 20,
      }),
    ]);
    freshnessData = [
      { timeframe: "1day", candles: daily.candles, fetchedAt: daily.fetchedAt },
      { timeframe: entryTimeframe, candles: entry.candles, fetchedAt: entry.fetchedAt },
      { timeframe: "15min", candles: monitoring.candles, fetchedAt: monitoring.fetchedAt },
    ];
  } catch (error) {
    console.error("Unable to validate stored candles before AI signal analysis.", error);
    return NextResponse.json(
      { error: "Stored market data is unavailable. The AI review was not run." },
      { status: 503 },
    );
  }

  const assessedFeeds = freshnessData.map((feed) => ({
    ...feed,
    freshness: assessMarketDataFreshness({
      timeframe: feed.timeframe as FreshnessTimeframe,
      candles: feed.candles,
      fetchedAt: feed.fetchedAt,
    }),
  }));
  const requestCandles = [
    { timeframe: "1day" as const, candles: signal.dailyCandles },
    { timeframe: entryTimeframe, candles: signal.entryCandles },
    { timeframe: "15min" as const, candles: signal.monitoringCandles },
  ];
  const requestMatchesLatest = requestCandles.every((requestFeed) => {
    const storedFeed = assessedFeeds.find(
      (feed) => feed.timeframe === requestFeed.timeframe,
    );
    return (
      storedFeed?.freshness.latestClosedCandleAt != null &&
      requestFeed.candles.at(-1)?.time ===
        storedFeed.freshness.latestClosedCandleAt
    );
  });
  const staleFeeds = assessedFeeds.filter(
    (feed) => feed.freshness.status !== "FRESH",
  );
  if (staleFeeds.length > 0 || !requestMatchesLatest) {
    const details = staleFeeds
      .map((feed) => `${feed.timeframe}: ${feed.freshness.reason}`)
      .join(" ");
    return NextResponse.json(
      {
        status: "STALE",
        error: `DATA STALE — NO NEW TRADE. ${details || "The submitted candles are no longer the latest completed database candles."} Refresh the signal data and try again.`,
      },
      { status: 409 },
    );
  }

  try {
    let reviewSignal = signal;
    if (
      signal.direction !== "WAIT" &&
      signal.entryMin != null &&
      signal.entryMax != null &&
      signal.entryCandles.length > 0
    ) {
      const durationMs = signal.entryTimeframe === "H4"
        ? 4 * 60 * 60 * 1000
        : 60 * 60 * 1000;
      const validFromMs =
        Date.parse(signal.entryCandles.at(-1)!.time) + durationMs;
      const validatedMonitoringCandles = filterClosedCandles(
        signal.monitoringCandles,
        15 * 60 * 1000,
      );
      const window = evaluateTradePlanWindow({
        direction: signal.direction,
        entryMin: signal.entryMin,
        entryMax: signal.entryMax,
        stopLoss: signal.stop,
        takeProfit: signal.target,
        validFromMs,
        validUntilMs: validFromMs + durationMs,
        monitorCandles: validatedMonitoringCandles,
      });
      reviewSignal = {
        ...signal,
        monitoringCandles: validatedMonitoringCandles,
        entryStatus: window.status,
        entryConfirmation:
          window.status === "READY"
            ? "Confirmed"
            : window.status === "STALE"
              ? "Stale data"
              : "Waiting",
      };
    }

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
                "entryTiming",
                "suggestedEntry",
                "suggestedStopLoss",
                "suggestedTakeProfit",
              ],
              properties: {
                verdict: { type: "string", enum: verdicts },
                confidenceScore: { type: "integer", minimum: 0, maximum: 100 },
                summary: { type: "string" },
                reasons: { type: "array", items: { type: "string" } },
                riskFlags: { type: "array", items: { type: "string" } },
                suggestedAction: { type: "string", enum: actions },
                entryTiming: {
                  type: "string",
                  enum: [
                    "Entry zone currently confirmed",
                    "Wait for entry-zone confirmation",
                    "No trade",
                  ],
                },
                suggestedEntry: { type: ["number", "null"] },
                suggestedStopLoss: { type: ["number", "null"] },
                suggestedTakeProfit: { type: ["number", "null"] },
              },
            },
          },
        },
        messages: [
          {
            role: "system",
            content:
              "You are an independent, cautious technical-analysis explainer for forex, commodity, index, crypto and stock CFD markets. Inspect the supplied recent completed daily, selected entry-timeframe, and monitoring OHLC candles yourself. Explain the price structure and momentum for the selected strategy and timeframe, and provide a verdict with reasons and risk flags. AI is explanation-only: never recommend an action, propose entry/stop/target prices, or change the deterministic strategy direction or levels. Always return suggestedAction Wait, entryTiming No trade, and null suggested prices. Never invent market data or claim access to live prices, news, or data not supplied. These are explanations only, never orders or personalized financial advice. The confidenceScore is qualitative, not a probability; ruleScore is a separate checklist score.",
          },
          {
            role: "user",
            content: `A user explicitly requested an AI review for this ${reviewSignal.strategyName} candidate on ${reviewSignal.entryTimeframe}. Independently inspect the supplied OHLC candles and indicator context. Give an evidence-based verdict and reasons, plus an advisory entry time and price plan if the setup is valid. Do not merely restate the strategy result:\n${JSON.stringify(reviewSignal)}`,
          },
        ],
      },
      { signal: AbortSignal.timeout(20_000) },
    );
    const analysis = parseModelResponse(
      completion.choices[0]?.message.content ?? null,
    );
    const directionDisagrees =
      (reviewSignal.direction === "BUY" && analysis.verdict.includes("Sell")) ||
      (reviewSignal.direction === "SELL" && analysis.verdict.includes("Buy"));
    const invalidEntryState =
      reviewSignal.entryStatus === "STALE" ||
      reviewSignal.entryStatus === "MISSED" ||
      reviewSignal.entryStatus === "INVALIDATED" ||
      reviewSignal.entryStatus === "EXPIRED" ||
      reviewSignal.entryConfirmation === "Stale data" ||
      reviewSignal.entryConfirmation === "Not monitored";
    const suggestedEntry = analysis.suggestedEntry;
    const suggestedStopLoss = analysis.suggestedStopLoss;
    const suggestedTakeProfit = analysis.suggestedTakeProfit;
    const pip = getInstrument(signal.pair)?.pipSize ?? 0.0001;
    const hasSafeProposedLevels =
      reviewSignal.direction !== "WAIT" &&
      reviewSignal.riskValidation === "Passed" &&
      reviewSignal.entryMin != null &&
      reviewSignal.entryMax != null &&
      reviewSignal.entryMin <= reviewSignal.entryMax &&
      suggestedEntry != null &&
      suggestedStopLoss != null &&
      suggestedTakeProfit != null &&
      [suggestedEntry, suggestedStopLoss, suggestedTakeProfit].every(
        (value) => Number.isFinite(value) && value > 0,
      ) &&
      suggestedEntry >= reviewSignal.entryMin &&
      suggestedEntry <= reviewSignal.entryMax &&
      (reviewSignal.direction === "BUY"
        ? suggestedStopLoss < suggestedEntry &&
          suggestedTakeProfit > suggestedEntry
        : suggestedStopLoss > suggestedEntry &&
          suggestedTakeProfit < suggestedEntry) &&
      Math.abs(suggestedEntry - suggestedStopLoss) >= pip &&
      Math.abs(suggestedEntry - suggestedStopLoss) <=
        Math.max(reviewSignal.atr14 * 5, pip * 20) &&
      Math.abs(suggestedTakeProfit - suggestedEntry) <=
        Math.max(reviewSignal.atr14 * 10, pip * 40) &&
      Math.abs(suggestedTakeProfit - suggestedEntry) /
        Math.abs(suggestedEntry - suggestedStopLoss) >=
        1.5 &&
      Math.abs(suggestedTakeProfit - suggestedEntry) /
        Math.abs(suggestedEntry - suggestedStopLoss) <=
        5;
    const canOfferLevels =
      hasSafeProposedLevels && !directionDisagrees && !invalidEntryState;
    const enforcedRiskFlags: string[] = [];

    if (
      reviewSignal.direction === "WAIT" ||
      reviewSignal.riskValidation === "Failed" ||
      directionDisagrees ||
      invalidEntryState ||
      !canOfferLevels
    ) {
      if (!hasSafeProposedLevels && reviewSignal.direction !== "WAIT") {
        enforcedRiskFlags.push(
          "The model's proposed levels were missing or failed price, stop, target, or reward-to-risk validation.",
        );
      }
      analysis.entryTiming = "No trade";
      analysis.suggestedEntry = null;
      analysis.suggestedStopLoss = null;
      analysis.suggestedTakeProfit = null;
      analysis.suggestedAction = "Wait";
      analysis.riskFlags.push(
        reviewSignal.direction === "WAIT"
          ? "The strategy has no directional setup; the model's independent verdict is informational only."
          : reviewSignal.riskValidation === "Failed"
            ? "Risk validation failed; the model's independent verdict is informational only."
            : directionDisagrees
              ? "The model's independent view conflicts with the strategy direction; no action is suggested."
              : invalidEntryState
                ? "The entry window is stale, invalidated, missed, or expired; no entry levels are offered."
                : "No safe, validated entry plan is available.",
      );
    } else if (reviewSignal.entryStatus !== "READY" || reviewSignal.entryConfirmation !== "Confirmed") {
      analysis.entryTiming = "Wait for entry-zone confirmation";
      analysis.suggestedEntry = suggestedEntry;
      analysis.suggestedStopLoss = suggestedStopLoss;
      analysis.suggestedTakeProfit = suggestedTakeProfit;
      if (analysis.suggestedAction !== "Wait") {
        analysis.suggestedAction = "Monitor";
      }
      enforcedRiskFlags.push(
        reviewSignal.entryConfirmation === "Stale data"
          ? "Monitoring candles are stale; this directional setup is not a confirmed entry."
          : reviewSignal.entryConfirmation === "Not monitored"
            ? "Entry confirmation is not monitored for this signal."
            : "Fresh monitoring data has not confirmed price inside the entry zone.",
      );
    } else {
      analysis.entryTiming = "Entry zone currently confirmed";
      analysis.suggestedEntry = suggestedEntry;
      analysis.suggestedStopLoss = suggestedStopLoss;
      analysis.suggestedTakeProfit = suggestedTakeProfit;
      if (
        analysis.suggestedAction === "Consider entry" &&
        !["Strong Buy", "Strong Sell"].includes(analysis.verdict)
      ) {
        analysis.suggestedAction = "Monitor";
      }
    }
    analysis.riskFlags = [
      ...new Set([...enforcedRiskFlags, ...analysis.riskFlags]),
    ].slice(0, 8);
    analysis.suggestedAction = "Wait";
    analysis.entryTiming = "No trade";
    analysis.suggestedEntry = null;
    analysis.suggestedStopLoss = null;
    analysis.suggestedTakeProfit = null;
    analysis.riskFlags = [
      ...analysis.riskFlags.slice(0, 7),
      "AI is explanation-only; the rule-based strategy owns all directions and levels.",
    ];
    if (signal.direction !== "WAIT") {
      await updateSignalAiVerdict(signal.signalKey, analysis.verdict);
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
