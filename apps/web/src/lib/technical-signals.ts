import { evaluateLondonMomentumRules } from '@trademind/shared/london-momentum-rules';
import { MarketCandle, Signal } from './../../../../packages/shared/src/trademind-types';

const pairs = ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"] as const;

function ema(values: number[], period: number) {
  const multiplier = 2 / (period + 1);
  let average =
    values.slice(0, period).reduce((total, value) => total + value, 0) / period;

  for (let index = period; index < values.length; index += 1) {
    average = (values[index] - average) * multiplier + average;
  }
  return average;
}

export function calculateTechnicalIndicators(candles: MarketCandle[]) {
  const period = 14;

  if (
    !Array.isArray(candles) ||
    candles.length < 50 ||
    candles.some(
      (candle) =>
        !Number.isFinite(candle.open) ||
        !Number.isFinite(candle.high) ||
        !Number.isFinite(candle.low) ||
        !Number.isFinite(candle.close) ||
        candle.high < candle.low ||
        candle.high < Math.max(candle.open, candle.close) ||
        candle.low > Math.min(candle.open, candle.close),
    )
  ) {
    throw new Error(
      "At least 50 valid OHLC candles are required to calculate technical indicators.",
    );
  }

  const closes = candles.map((candle) => candle.close);

  function calculateEma(values: number[], length: number): number {
    if (values.length < length) {
      throw new Error(`EMA requires at least ${length} values.`);
    }

    const seed =
      values.slice(0, length).reduce((sum, value) => sum + value, 0) / length;

    const multiplier = 2 / (length + 1);
    let average = seed;

    for (let index = length; index < values.length; index += 1) {
      average = (values[index] - average) * multiplier + average;
    }

    return average;
  }

  // RSI using Wilder's smoothed average gains and losses.
  const changes: number[] = [];

  for (let index = 1; index < closes.length; index += 1) {
    changes.push(closes[index] - closes[index - 1]);
  }

  let averageGain =
    changes
      .slice(0, period)
      .reduce((sum, change) => sum + Math.max(change, 0), 0) / period;

  let averageLoss =
    changes
      .slice(0, period)
      .reduce((sum, change) => sum + Math.max(-change, 0), 0) / period;

  for (let index = period; index < changes.length; index += 1) {
    const change = changes[index];

    averageGain = (averageGain * (period - 1) + Math.max(change, 0)) / period;

    averageLoss = (averageLoss * (period - 1) + Math.max(-change, 0)) / period;
  }

  const rsi14 =
    averageGain === 0 && averageLoss === 0
      ? 50
      : averageLoss === 0
        ? 100
        : averageGain === 0
          ? 0
          : 100 - 100 / (1 + averageGain / averageLoss);

  // ATR using true range and Wilder's smoothing.
  const trueRanges: number[] = [];

  for (let index = 1; index < candles.length; index += 1) {
    const candle = candles[index];
    const previousClose = candles[index - 1].close;

    trueRanges.push(
      Math.max(
        candle.high - candle.low,
        Math.abs(candle.high - previousClose),
        Math.abs(candle.low - previousClose),
      ),
    );
  }

  let atr14 =
    trueRanges.slice(0, period).reduce((sum, value) => sum + value, 0) / period;

  for (let index = period; index < trueRanges.length; index += 1) {
    atr14 = (atr14 * (period - 1) + trueRanges[index]) / period;
  }

  const ema20 = calculateEma(closes, 20);
  const ema50 = calculateEma(closes, 50);

  return {
    ema20,
    ema50,
    rsi14,
    atr14,
  };
}

export function evaluateSignalRuleScore({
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
  pullbackDetected: "Detected" | "Not detected" | "Not evaluated";
  entryConfirmation: "Confirmed" | "Waiting" | "Stale data" | "Not monitored";
  riskValidation: "Passed" | "Failed";
  passed: number;
  total: number;
  rsi14: number;
}): {
  ruleScore: number;
  ruleGrade: "A" | "B" | "C" | "D";
  rationale: string[];
} {
  const validRuleCounts =
    Number.isInteger(passed) &&
    Number.isInteger(total) &&
    total >= 0 &&
    passed >= 0 &&
    passed <= total;
  if (!validRuleCounts || !Number.isFinite(rsi14)) {
    throw new Error(
      "Rule-score inputs must contain valid rule counts and RSI.",
    );
  }

  const trendPoints = dailyTrend === "Neutral" ? 0 : 20;
  const pullbackPoints = pullbackDetected === "Detected" ? 20 : 0;
  const entryPoints =
    entryConfirmation === "Confirmed"
      ? 20
      : entryConfirmation === "Waiting"
        ? 10
        : 0;
  const riskPoints = riskValidation === "Passed" ? 20 : 0;
  const rulePoints = total > 0 ? (passed / total) * 15 : 0;
  const momentumSupportsDirection =
    (direction === "BUY" && rsi14 >= 50 && rsi14 <= 70) ||
    (direction === "SELL" && rsi14 >= 30 && rsi14 <= 50);
  const momentumPoints = momentumSupportsDirection ? 5 : 0;
  const bounded = Math.round(
    trendPoints +
      pullbackPoints +
      entryPoints +
      riskPoints +
      rulePoints +
      momentumPoints,
  );
  const grade: "A" | "B" | "C" | "D" =
    bounded >= 85 ? "A" : bounded >= 70 ? "B" : bounded >= 50 ? "C" : "D";

  const rationale: string[] = [];
  rationale.push(
    dailyTrend === "Neutral"
      ? "No qualifying bullish or bearish daily trend was available (neutral or insufficient history, 0/20 rule points)."
      : `${dailyTrend} daily trend is present (20/20 rule points); this is trend context, not an entry by itself.`,
  );
  rationale.push(
    pullbackDetected === "Detected"
      ? "The strategy's intraday pullback conditions passed (20/20 rule points)."
      : pullbackDetected === "Not detected"
        ? "The strategy's intraday pullback conditions did not pass (0/20 rule points)."
        : "The intraday pullback could not be evaluated with the available data (0/20 rule points).",
  );
  rationale.push(
    entryConfirmation === "Confirmed"
      ? "A fresh monitoring candle confirmed price within the planned entry zone (20/20 rule points)."
      : entryConfirmation === "Waiting"
        ? "Entry-zone confirmation is still pending (10/20 rule points)."
        : entryConfirmation === "Stale data"
          ? "Entry confirmation cannot be assessed because the monitoring candles are stale (0/20 rule points)."
          : "Entry confirmation is not monitored for this signal path (0/20 rule points).",
  );
  rationale.push(
    riskValidation === "Passed"
      ? "The stop, target, and minimum reward-to-risk checks passed (20/20 rule points)."
      : "The stop, target, or reward-to-risk checks failed (0/20 rule points).",
  );
  rationale.push(
    total > 0
      ? `${passed}/${total} enabled strategy rules passed (${rulePoints.toFixed(1)}/15 rule points).`
      : "No enabled strategy rules were evaluated (0/15 rule points).",
  );
  rationale.push(
    direction === "WAIT"
      ? `RSI is ${rsi14.toFixed(1)}; no directional momentum points are assigned while the strategy is waiting.`
      : momentumSupportsDirection
        ? `RSI ${rsi14.toFixed(1)} is within the configured momentum range for ${direction} (5/5 rule points).`
        : `RSI ${rsi14.toFixed(1)} is outside the configured momentum range for ${direction} (0/5 rule points).`,
  );

  return { ruleScore: bounded, ruleGrade: grade, rationale };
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
const direction: Signal["direction"] = ruleDecision.direction;    const side = direction === "SELL" ? "Short" : "Long";
    const swing = candles.slice(-5);
    const pip = pair.endsWith("JPY") ? 0.01 : 0.0001;
    const stop =
      direction === "SELL"
        ? Math.max(...swing.map((candle) => candle.high)) + pip
        : Math.min(...swing.map((candle) => candle.low)) - pip;
    const risk = Math.abs(last.close - stop);
    const target =
      side === "Long" ? last.close + risk * 2 : last.close - risk * 2;
    const dailyTrend = "Neutral";
    const pullbackDetected =
      ruleDecision.longChecks[2] || ruleDecision.shortChecks[2]
        ? "Detected"
        : "Not detected";
    const entryConfirmation = "Not monitored";
    const riskValidation =
      direction !== "WAIT" &&
      risk > 0 &&
      Number.isFinite(risk) &&
      Number.isFinite(target)
        ? "Passed"
        : "Failed";
    const ruleScore = evaluateSignalRuleScore({
      direction,
      dailyTrend,
      pullbackDetected,
      entryConfirmation,
      riskValidation,
      passed: ruleDecision.passed,
      total: ruleDecision.enabledCount,
      rsi14,
    });

    return [
      {
        pair,
        direction,
        timeframe: "1H",
        passed: ruleDecision.passed,
        total: ruleDecision.enabledCount,
        rr: direction === "WAIT" ? "—" : "1:2.0",
        regime: Math.abs(ema20 - ema50) > atr14 * 0.25 ? "Trending" : "Ranging",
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
        ruleScore: ruleScore.ruleScore,
        ruleGrade: ruleScore.ruleGrade,
        rationale: ruleScore.rationale,
      },
    ];
  });
}
