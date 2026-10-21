import type { MarketCandle, Signal } from "@/lib/trademind-types";
import { evaluateLondonMomentumRules } from "@/lib/london-momentum-rules.mjs";

const pairs = ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"] as const;

function ema(values: number[], period: number) {
  const multiplier = 2 / (period + 1);
  let average =
    values.slice(0, period).reduce((total, value) => total + value, 0) /
    period;

  for (let index = period; index < values.length; index += 1) {
    average =
      (values[index] - average) * multiplier + average;
  }
  return average;
}

export function calculateTechnicalIndicators(candles: MarketCandle[]) {
  const closes = candles.map((candle) => candle.close);
  const ema20 = ema(closes, 20);
  const ema50 = ema(closes, 50);
  const changes = closes.slice(-15).slice(1).map((close, index) => close - closes.slice(-15)[index]);
  const gains = changes.reduce((total, change) => total + Math.max(change, 0), 0) / 14;
  const losses = changes.reduce((total, change) => total + Math.max(-change, 0), 0) / 14;
  const rsi14 = losses === 0 ? 100 : 100 - 100 / (1 + gains / losses);
  const recent = candles.slice(-14);
  const atr14 =
    recent.reduce((total, candle, index) => {
      const previousClose =
        candles[candles.length - recent.length + index - 1]?.close ??
        candle.close;
      return (
        total +
        Math.max(
          candle.high - candle.low,
          Math.abs(candle.high - previousClose),
          Math.abs(candle.low - previousClose),
        )
      );
    }, 0) / recent.length;

  return { ema20, ema50, rsi14, atr14 };
}

export function evaluateSignalConfidence({
  direction,
  dailyTrend,
  pullbackDetected,
  entryConfirmation,
  riskValidation,
  passed,
  total,
  rsi14,
}: {
  direction: "BUY" | "SELL" | "WAIT";
  dailyTrend: "Bullish" | "Bearish" | "Neutral";
  pullbackDetected: "Detected" | "Not detected";
  entryConfirmation: "Confirmed" | "Waiting";
  riskValidation: "Passed" | "Failed";
  passed: number;
  total: number;
  rsi14: number;
}): {
  confidenceScore: number;
  confidenceGrade: "A" | "B" | "C" | "D";
  rationale: string[];
} {
  let score = 40;

  if (direction !== "WAIT") score += 18;
  if (dailyTrend !== "Neutral") score += 12;
  if (pullbackDetected === "Detected") score += 12;
  if (entryConfirmation === "Confirmed") score += 12;
  if (riskValidation === "Passed") score += 14;
  if (total > 0) score += Math.min(18, (passed / total) * 18);
  if (rsi14 >= 55 && rsi14 <= 70) score += 8;
  if (direction === "WAIT") score -= 12;

  const bounded = Math.max(0, Math.min(100, Math.round(score)));
  const grade: "A" | "B" | "C" | "D" =
    bounded >= 85 ? "A" : bounded >= 70 ? "B" : bounded >= 55 ? "C" : "D";

  const rationale: string[] = [];
  if (dailyTrend !== "Neutral") {
    rationale.push(`${dailyTrend} daily trend is aligned with the setup.`);
  } else {
    rationale.push("Daily trend is neutral, so the edge is weaker.");
  }
  if (pullbackDetected === "Detected") {
    rationale.push("The lower-timeframe pullback is confirmed.");
  } else {
    rationale.push("Pullback confirmation has not been established yet.");
  }
  if (entryConfirmation === "Confirmed") {
    rationale.push("The entry candle closed in the expected direction.");
  } else {
    rationale.push("Entry timing is still waiting on confirmation.");
  }
  if (riskValidation === "Passed") {
    rationale.push("Risk remains within the configured paper-trade envelope.");
  } else {
    rationale.push("Risk validation failed, so the setup is not actionable.");
  }

  return { confidenceScore: bounded, confidenceGrade: grade, rationale };
}

export function buildTechnicalSignals(
  candleSets: Record<string, MarketCandle[]>,
  enabledRules: boolean[] = [true, true, true, false, true],
): Signal[] {
  return pairs.flatMap((pair) => {
    const allCandles = candleSets[pair];
    if (!allCandles || allCandles.length < 51) {
      return [];
    }
    const candles = allCandles.slice(0, -1);
    const last = candles[candles.length - 1];
    const { ema20, ema50, rsi14, atr14 } =
      calculateTechnicalIndicators(candles);
    const ruleDecision = evaluateLondonMomentumRules({
      candles,
      signalIndex: candles.length - 1,
      ema20,
      ema50,
      enabledRules,
    });
    const direction = ruleDecision.direction;
    const side = direction === "SELL" ? "Short" : "Long";
    const swing = candles.slice(-5);
    const pip = pair.endsWith("JPY") ? 0.01 : 0.0001;
    const stop =
      direction === "SELL"
        ? Math.max(...swing.map((candle) => candle.high)) + pip
        : Math.min(...swing.map((candle) => candle.low)) - pip;
    const risk = Math.abs(last.close - stop);
    const target =
      side === "Long" ? last.close + risk * 2 : last.close - risk * 2;
    const dailyTrend = direction === "SELL" ? "Bearish" : direction === "BUY" ? "Bullish" : "Neutral";
    const pullbackDetected = direction === "WAIT" ? "Not detected" : "Detected";
    const entryConfirmation = direction === "WAIT" ? "Waiting" : "Confirmed";
    const riskValidation = risk > 0 && Number.isFinite(risk) ? "Passed" : "Failed";
    const confidence = evaluateSignalConfidence({
      direction,
      dailyTrend,
      pullbackDetected,
      entryConfirmation,
      riskValidation,
      passed: ruleDecision.passed,
      total: ruleDecision.enabledCount,
      rsi14,
    });

    return [{
      pair,
      direction,
      timeframe: "1H",
      passed: ruleDecision.passed,
      total: ruleDecision.enabledCount,
      rr: direction === "WAIT" ? "—" : "1:2.0",
      regime:
        Math.abs(ema20 - ema50) > atr14 * 0.25 ? "Trending" : "Ranging",
      note: `${ruleDecision.passed}/${ruleDecision.enabledCount} enabled London Momentum Pullback rules currently pass. Indicators use ${candles.length} stored hourly candles and ignore the newest candle to avoid using an unfinished bar.`,
      time: last.time,
      price: last.close,
      ema20,
      ema50,
      rsi14,
      atr14,
      candleCount: candles.length,
      entry: last.close,
      stop,
      target,
      dailyTrend,
      pullbackDetected,
      entryConfirmation,
      riskValidation,
      finalDecision: direction,
      confidenceScore: confidence.confidenceScore,
      confidenceGrade: confidence.confidenceGrade,
      rationale: confidence.rationale,
    }];
  });
}
