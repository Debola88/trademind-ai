export const londonMomentumRuleDefinitions = [
  {
    name: "EMA20 / EMA50 trend alignment",
    description:
      "Longs require EMA20 above EMA50; shorts require EMA20 below EMA50. When disabled, trend alignment is not checked.",
  },
  {
    name: "London session only",
    description:
      "The signal candle must be on a weekday from 07:00 up to (but not including) 11:00 Europe/London time.",
  },
  {
    name: "EMA20 pullback",
    description:
      "Longs must touch or cross below EMA20 within the last five candles and close above it; shorts use the mirrored test.",
  },
  {
    name: "Liquidity sweep",
    description:
      "Longs must make a low below the previous five candles and close above the prior candle's close; shorts use the mirrored high/close test.",
  },
  {
    name: "Directional candle confirmation",
    description:
      "Longs require a bullish candle closing above EMA20; shorts require a bearish candle closing below EMA20.",
  },
];

function isLondonSession(timestamp) {
  const normalized = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(timestamp)
    ? timestamp.replace(" ", "T")
    : `${timestamp.replace(" ", "T")}Z`;
  const date = new Date(normalized);
  if (!Number.isFinite(date.getTime())) {
    throw new Error(`Invalid candle timestamp: ${timestamp}`);
  }

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    weekday: "short",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const weekday = parts.find((part) => part.type === "weekday")?.value;
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  return weekday !== "Sat" && weekday !== "Sun" && hour >= 7 && hour < 11;
}

export function evaluateLondonMomentumRules({
  candles,
  signalIndex,
  ema20,
  ema50,
  enabledRules,
}) {
  const candle = candles[signalIndex];
  const previous = candles[signalIndex - 1];
  const previousFive = candles.slice(signalIndex - 5, signalIndex);
  const recentFive = candles.slice(signalIndex - 4, signalIndex + 1);
  if (!candle || !previous || previousFive.length !== 5) {
    throw new Error("Five preceding candles are required to evaluate the strategy.");
  }

  const londonSession = isLondonSession(candle.time);
  const longChecks = [
    ema20 > ema50,
    londonSession,
    recentFive.some((item) => item.low <= ema20) && candle.close > ema20,
    candle.low < Math.min(...previousFive.map((item) => item.low)) &&
      candle.close > previous.close,
    candle.close > candle.open && candle.close > ema20,
  ];
  const shortChecks = [
    ema20 < ema50,
    londonSession,
    recentFive.some((item) => item.high >= ema20) && candle.close < ema20,
    candle.high > Math.max(...previousFive.map((item) => item.high)) &&
      candle.close < previous.close,
    candle.close < candle.open && candle.close < ema20,
  ];
  const activeRules = londonMomentumRuleDefinitions.map(
    (_, index) => enabledRules[index] ?? true,
  );
  const enabledCount = activeRules.filter(Boolean).length;
  const passes = (checks) =>
    enabledCount > 0 &&
    checks.every((passed, index) => !activeRules[index] || passed);
  const direction = passes(longChecks)
    ? "BUY"
    : passes(shortChecks)
      ? "SELL"
      : "WAIT";
  const resultChecks =
    direction === "SELL"
      ? shortChecks
      : direction === "BUY"
        ? longChecks
        : longChecks.filter((_, index) => activeRules[index]).length >=
            shortChecks.filter((_, index) => activeRules[index]).length
          ? longChecks
          : shortChecks;
  const passed = resultChecks.filter(
    (passed, index) => activeRules[index] && passed,
  ).length;

  return {
    direction,
    enabledCount,
    passed,
    longChecks,
    shortChecks,
  };
}
