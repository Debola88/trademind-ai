import type { MarketCandle, Signal } from "@/lib/trademind-types";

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

function indicators(candles: MarketCandle[]) {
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

function londonSession(timestamp: string) {
  const date = new Date(timestamp);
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

export function buildTechnicalSignals(
  candleSets: Record<string, MarketCandle[]>,
  enabledRules: boolean[] = [true, true, true, false, true],
): Signal[] {
  const activeRules = Array.from(
    { length: 5 },
    (_, index) => enabledRules[index] ?? true,
  );
  const totalActiveRules = activeRules.filter(Boolean).length;
  return pairs.flatMap((pair) => {
    const allCandles = candleSets[pair];
    if (!allCandles || allCandles.length < 51) {
      return [];
    }
    const candles = allCandles.slice(0, -1);
    const last = candles[candles.length - 1];
    const previous = candles[candles.length - 2];
    const { ema20, ema50, rsi14, atr14 } = indicators(candles);
    const isLondon = londonSession(last.time);
    const trendUp = ema20 > ema50;
    const trendDown = ema20 < ema50;
    const longPullback = last.low <= ema20 && last.close > ema20;
    const shortPullback = last.high >= ema20 && last.close < ema20;
    const recent = candles.slice(-6, -1);
    const sweptLow =
      last.low < Math.min(...recent.map((candle) => candle.low)) &&
      last.close > previous.close;
    const sweptHigh =
      last.high > Math.max(...recent.map((candle) => candle.high)) &&
      last.close < previous.close;
    const bullishConfirmation = last.close > last.open && last.close > ema20;
    const bearishConfirmation = last.close < last.open && last.close < ema20;
    const longChecks = [
      trendUp,
      isLondon,
      longPullback,
      sweptLow,
      bullishConfirmation,
    ];
    const shortChecks = [
      trendDown,
      isLondon,
      shortPullback,
      sweptHigh,
      bearishConfirmation,
    ];
    const passesRules = (checks: boolean[]) =>
      totalActiveRules > 0 &&
      checks.every((passed, index) => !activeRules[index] || passed);
    const direction = passesRules(longChecks)
      ? "BUY"
      : passesRules(shortChecks)
        ? "SELL"
        : "WAIT";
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
    const passedChecks = direction === "SELL" ? shortChecks : longChecks;
    const passed = passedChecks.filter(
      (check, index) => activeRules[index] && check,
    ).length;

    return [{
      pair,
      direction,
      timeframe: "1H",
      passed,
      total: totalActiveRules,
      rr: direction === "WAIT" ? "—" : "1:2.0",
      regime:
        Math.abs(ema20 - ema50) > atr14 * 0.25 ? "Trending" : "Ranging",
      note: `${passed}/${totalActiveRules} enabled London Momentum Pullback rules currently pass. Indicators use ${candles.length} stored hourly candles and ignore the newest candle to avoid using an unfinished bar.`,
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
    }];
  });
}
