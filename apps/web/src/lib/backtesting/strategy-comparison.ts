export type ComparisonTrade = {
  result: string;
  pnl: number;
  netR: number;
  time: string;
  exitTime?: string | null;
};

export type ComparisonEquityCurve = {
  symbol: string;
  points: Array<{ time: string; value: number }>;
};

export type StrategyComparisonMetrics = {
  closedTrades: number;
  expectancyR: number;
  expectancyUsd: number;
  maxDrawdownPct: number;
  profitableMonths: number;
  activeMonths: number;
  profitableMonthsPct: number;
};

function timestampMs(time: string) {
  const isoTime = time.replace(" ", "T");
  const normalized = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(isoTime)
    ? isoTime
    : `${isoTime}Z`;
  return Date.parse(normalized);
}

export function summarizeStrategyComparison(
  trades: ComparisonTrade[],
  equityCurves: ComparisonEquityCurve[],
  startingBalance: number,
  startTime: string,
  endTime: string,
): StrategyComparisonMetrics {
  const startTimestamp = timestampMs(startTime);
  const endTimestamp = timestampMs(endTime);
  if (
    !Number.isFinite(startTimestamp) ||
    !Number.isFinite(endTimestamp) ||
    endTimestamp < startTimestamp ||
    !Number.isFinite(startingBalance) ||
    startingBalance <= 0 ||
    equityCurves.length === 0
  ) {
    throw new Error("Cannot compare strategies without a valid shared test window and equity history.");
  }

  const closedTrades = trades.filter((trade) => trade.result !== "Open");
  const months = new Map<string, number>();
  for (const trade of closedTrades) {
    const exitTimestamp = timestampMs(trade.exitTime ?? trade.time);
    if (!Number.isFinite(exitTimestamp)) {
      throw new Error("Strategy comparison encountered a trade with an invalid exit time.");
    }
    if (exitTimestamp < startTimestamp || exitTimestamp > endTimestamp) {
      continue;
    }
    const exitDate = new Date(exitTimestamp);
    const month = `${exitDate.getUTCFullYear()}-${String(
      exitDate.getUTCMonth() + 1,
    ).padStart(2, "0")}`;
    months.set(month, (months.get(month) ?? 0) + trade.pnl);
  }

  const events = equityCurves.flatMap((curve) =>
    curve.points.map((point) => ({
      symbol: curve.symbol,
      timestamp: timestampMs(point.time),
      value: point.value,
    })),
  );
  if (
    events.some(
      (event) =>
        !Number.isFinite(event.timestamp) || !Number.isFinite(event.value),
    )
  ) {
    throw new Error("Strategy comparison encountered invalid equity history.");
  }
  events.sort((left, right) => left.timestamp - right.timestamp);

  const allocation = startingBalance / equityCurves.length;
  const pairEquities = new Map(
    equityCurves.map((curve) => [curve.symbol, allocation] as const),
  );
  let peak = startingBalance;
  let maxDrawdownPct = 0;
  for (let index = 0; index < events.length; ) {
    const timestamp = events[index].timestamp;
    while (index < events.length && events[index].timestamp === timestamp) {
      pairEquities.set(events[index].symbol, events[index].value);
      index += 1;
    }
    const equity = Array.from(pairEquities.values()).reduce(
      (total, value) => total + value,
      0,
    );
    peak = Math.max(peak, equity);
    maxDrawdownPct = Math.max(
      maxDrawdownPct,
      peak > 0 ? ((peak - equity) / peak) * 100 : 0,
    );
  }

  const activeMonths = Array.from(months.values());
  const profitableMonths = activeMonths.filter((pnl) => pnl > 0).length;
  return {
    closedTrades: closedTrades.length,
    expectancyR:
      closedTrades.length === 0
        ? 0
        : closedTrades.reduce((total, trade) => total + trade.netR, 0) /
          closedTrades.length,
    expectancyUsd:
      closedTrades.length === 0
        ? 0
        : closedTrades.reduce((total, trade) => total + trade.pnl, 0) /
          closedTrades.length,
    maxDrawdownPct,
    profitableMonths,
    activeMonths: activeMonths.length,
    profitableMonthsPct:
      activeMonths.length === 0
        ? 0
        : (profitableMonths / activeMonths.length) * 100,
  };
}

export function chooseStrategyComparisonWinner(
  trendPullback: StrategyComparisonMetrics,
  londonMomentum: StrategyComparisonMetrics,
): { winner: "Trend Pullback" | "London Momentum" | null; reason: string } {
  if (trendPullback.closedTrades < 30 || londonMomentum.closedTrades < 30) {
    return {
      winner: null,
      reason:
        "No winner selected: both strategies need at least 30 closed trades for a minimally useful comparison.",
    };
  }
  if (trendPullback.expectancyR <= 0 && londonMomentum.expectancyR <= 0) {
    return {
      winner: null,
      reason:
        "Neither strategy has positive net expectancy after the modeled trading costs.",
    };
  }

  const dominates = (
    candidate: StrategyComparisonMetrics,
    alternative: StrategyComparisonMetrics,
  ) =>
    candidate.expectancyR >= alternative.expectancyR &&
    candidate.maxDrawdownPct <= alternative.maxDrawdownPct &&
    candidate.profitableMonthsPct >= alternative.profitableMonthsPct &&
    (candidate.expectancyR > alternative.expectancyR ||
      candidate.maxDrawdownPct < alternative.maxDrawdownPct ||
      candidate.profitableMonthsPct > alternative.profitableMonthsPct);

  if (trendPullback.expectancyR > 0 && dominates(trendPullback, londonMomentum)) {
    return {
      winner: "Trend Pullback",
      reason:
        "Trend Pullback has positive net expectancy and is no worse on drawdown or profitable-month consistency.",
    };
  }
  if (londonMomentum.expectancyR > 0 && dominates(londonMomentum, trendPullback)) {
    return {
      winner: "London Momentum",
      reason:
        "London Momentum has positive net expectancy and is no worse on drawdown or profitable-month consistency.",
    };
  }
  return {
    winner: null,
    reason:
      "No clear winner: expectancy, drawdown, and profitable-month consistency do not all favor the same strategy.",
  };
}
