// "What this means": plain-English findings from a test report, written by
// fixed rules (no AI). Each finding is only shown when the numbers behind it
// are strong enough: a group must have enough trades, and a difference from
// the rest must be larger than normal ups and downs (about 2 standard errors).
// Findings point at what to look into; they are not instructions to tune the
// rules until the past looks perfect (the overfit check warns about that).

/** At most this many findings, most important first, so the list stays readable. */
export const MAX_FINDINGS = 6;
/** Fewest trades in a group before it can be called out. */
export const MIN_GROUP_TRADES = 15;
/** A group differs from the rest when the gap is this many standard errors. */
const SIGNIFICANT_Z = 2;

const r = (value) => `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(2)}R`;
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** The other trades' average and spread, worked out from the totals (exact). */
function restOf(pooled, group) {
  const n = pooled.trades - group.trades;
  if (n < 2 || pooled.stdR == null || group.stdR == null) return null;
  const sumSquares = (summary) => (summary.trades - 1) * summary.stdR ** 2 + summary.trades * summary.avgR ** 2;
  const total = pooled.totalR - group.totalR;
  const avgR = total / n;
  const squares = sumSquares(pooled) - sumSquares(group);
  const variance = Math.max(0, (squares - n * avgR ** 2) / (n - 1));
  return { trades: n, avgR, stdR: Math.sqrt(variance) };
}

/** How many standard errors the group's average sits below (negative) or above the rest's. */
function gapZ(group, rest) {
  const se = Math.sqrt(group.stdR ** 2 / group.trades + rest.stdR ** 2 / rest.trades);
  return se > 0 ? (group.avgR - rest.avgR) / se : 0;
}

/**
 * A group (session, side, market, weekday) that loses money while the others
 * make it. `pooled` must cover the same trades the groups were built from.
 */
function losingGroup(pooled, rows, { kind, what, advice }) {
  const findings = [];
  for (const row of rows) {
    const group = row.summary;
    if (!group || group.trades < MIN_GROUP_TRADES || group.avgR == null || group.avgR >= 0) continue;
    const rest = restOf(pooled, group);
    if (!rest || rest.avgR <= 0 || gapZ(group, rest) > -SIGNIFICANT_Z) continue;
    findings.push({
      id: `${kind}:${row.key}`,
      tone: "warn",
      weight: Math.abs(group.totalR),
      title: `${what(row.key)} lose money`,
      detail: `${r(group.avgR)} a trade over ${plural(group.trades, "trade")}, while the other trades make ${r(rest.avgR)}. The gap is bigger than normal ups and downs.`,
      action: advice(row.key),
    });
  }
  return findings;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function summarize(values) {
  const trades = values.length;
  if (trades === 0) return null;
  const totalR = values.reduce((sum, value) => sum + value, 0);
  const avgR = totalR / trades;
  const stdR = trades > 1 ? Math.sqrt(values.reduce((sum, value) => sum + (value - avgR) ** 2, 0) / (trades - 1)) : 0;
  return { trades, totalR, avgR, stdR };
}

const median = (values) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const hours = (minutes) => (minutes < 90 ? `${Math.max(1, Math.round(minutes))} minutes` : minutes < 48 * 60 ? `${Math.round(minutes / 60)} hours` : `${Math.round(minutes / 1440)} days`);

/**
 * @param {import("./report.d.mts").StrategyReport} report
 * @param {Array<{ entryMs: number; exitMs: number; r: number }>} trades  the report's trade log, decoded (may be empty)
 * @returns {Array<{ id: string; tone: "good" | "warn" | "info"; title: string; detail: string; action?: string }>}
 */
export function reportFindings(report, trades = []) {
  const pooled = report.pooled;
  if (!pooled || pooled.trades === 0 || pooled.avgR == null) return [];
  const warn = [];
  const info = [];

  if (pooled.trades < 100) {
    warn.push({
      id: "sample",
      tone: "warn",
      weight: 1000,
      title: "Too few trades to be sure",
      detail: `${plural(pooled.trades, "trade")} is not enough to tell skill from luck; results this small swing a lot.`,
      action: "Test more markets or a longer history before trusting it.",
    });
  }

  // Parts of the strategy that lose money while the rest makes it.
  if (pooled.avgR > 0) {
    warn.push(
      ...losingGroup(pooled, report.bySession ?? [], {
        kind: "session",
        what: (key) => `Trades entered in the ${key.replace(/\s*\(.*\)/, "")} session`,
        advice: (key) => `Look at why entries in the ${key} window fail. A time filter may help, but test it, then run the overfit check.`,
      }),
      ...losingGroup(pooled, report.byDirection ?? [], {
        kind: "direction",
        what: (key) => (key === "Long" ? "Buy trades" : "Sell trades"),
        advice: (key) => `The strategy may only work ${key === "Long" ? "selling" : "buying"} in this history. Check whether that matches the trend of the period before dropping one side.`,
      }),
      ...((report.byPair ?? []).length > 1
        ? losingGroup(pooled, report.byPair, {
            kind: "pair",
            what: (key) => `Trades on ${key}`,
            advice: (key) => `Consider running it without ${key}.`,
          })
        : []),
    );
    if (trades.length > 0) {
      const byDay = new Map();
      for (const trade of trades) {
        const day = new Date(trade.entryMs).getUTCDay();
        if (!byDay.has(day)) byDay.set(day, []);
        byDay.get(day).push(trade.r);
      }
      const rows = [...byDay.entries()].map(([day, values]) => ({ key: WEEKDAYS[day], summary: summarize(values) }));
      // Compared with the logged trades only: a long test keeps just its most recent trades in the log.
      const logged = summarize(trades.map((trade) => trade.r));
      warn.push(
        ...losingGroup(logged, rows, {
          kind: "weekday",
          what: (key) => `Trades opened on ${key}s`,
          advice: (key) => `Check what happens on ${key}s (news days, thin markets) before adding a day filter.`,
        }),
      );
    }
  }

  // A result that hangs on one month.
  if (pooled.totalR > 0 && (report.byMonth ?? []).length >= 3) {
    const best = [...report.byMonth].sort((a, b) => (b.summary?.totalR ?? 0) - (a.summary?.totalR ?? 0))[0];
    const share = best?.summary ? best.summary.totalR / pooled.totalR : 0;
    if (share >= 0.5) {
      warn.push({
        id: "month",
        tone: "warn",
        weight: 500 * share,
        title: "One month made most of the profit",
        detail: `${Math.round(share * 100)}% of the total came from ${best.key} alone. Without it the result is much weaker.`,
        action: "Ask whether that month was unusual (a big trend or news) and whether it will come again.",
      });
    }
  }

  if (trades.length >= 20) {
    const winners = trades.filter((trade) => trade.r > 0).map((trade) => (trade.exitMs - trade.entryMs) / 60_000);
    const losers = trades.filter((trade) => trade.r < 0).map((trade) => (trade.exitMs - trade.entryMs) / 60_000);
    const quickLoss = median(losers);
    const winHold = median(winners);
    // Losers cut much faster than winners run: the stop is hit soon after entry.
    if (losers.length >= 10 && winners.length >= 10 && quickLoss != null && winHold != null && quickLoss < winHold * 0.25) {
      info.push({
        id: "quick-stops",
        tone: "info",
        weight: 50,
        title: "Losing trades are stopped out quickly",
        detail: `Half the losers close within ${hours(quickLoss)}, while winners usually run ${hours(winHold)}.`,
        action: "Entries may come a little early, or the stop may sit inside normal noise. Test waiting for a candle to confirm, or a slightly wider stop.",
      });
    }

    // Losing streaks to expect.
    let streak = 0;
    let longest = 0;
    for (const trade of [...trades].sort((a, b) => a.exitMs - b.exitMs)) {
      streak = trade.r < 0 ? streak + 1 : 0;
      longest = Math.max(longest, streak);
    }
    if (longest >= 4) {
      info.push({
        id: "streak",
        tone: "info",
        weight: 40,
        title: `Expect ${longest} losses in a row`,
        detail: `The longest losing run in the test was ${longest} trades: about −${longest}% of the account at 1% risk per trade.`,
        action: "Decide now that a run like this will not make you stop or double the risk.",
      });
    }
  }

  // Large drawdowns at 1% risk.
  const drawdown = report.monteCarlo?.p95MaxDrawdownPct;
  if (drawdown != null && drawdown >= 20) {
    warn.push({
      id: "drawdown",
      tone: "warn",
      weight: 300,
      title: "Deep drawdowns at 1% risk",
      detail: `In 1 case in 20 the account fell more than ${Math.round(drawdown)}% from a peak.`,
      action: "Risk 0.5% per trade or less if you could not sit through that, and check the prop challenge odds before a funded account.",
    });
  }

  // How it makes money: few big winners or many small ones.
  if (pooled.winRatePct != null && pooled.avgR > 0) {
    if (pooled.winRatePct < 40) {
      info.push({
        id: "low-win-rate",
        tone: "info",
        weight: 30,
        title: "It wins by size, not by often",
        detail: `Only ${Math.round(pooled.winRatePct)}% of trades win; the winners are big enough to pay for the rest.`,
        action: "Most trades will lose. Never cut winners early: they are where all the profit is.",
      });
    } else if (pooled.winRatePct >= 60) {
      info.push({
        id: "high-win-rate",
        tone: "info",
        weight: 30,
        title: "It wins often, by small amounts",
        detail: `${Math.round(pooled.winRatePct)}% of trades win. A few large losses could undo many small wins.`,
        action: "Always keep the stop: one skipped stop can erase weeks of profit.",
      });
    }
  }

  // The good news, when there is nothing to warn about.
  if (warn.length === 0 && report.gate?.passed) {
    info.unshift({
      id: "clean",
      tone: "good",
      weight: 100,
      title: "No weak spots stood out",
      detail: `No session, side${(report.byPair ?? []).length > 1 ? ", market" : ""}${trades.length > 0 ? " or weekday" : ""} loses money on its own, and the profit is spread across months.`,
      action: "Run the overfit check, then forward test it on paper.",
    });
  }

  const byWeight = (a, b) => b.weight - a.weight;
  return [...warn.sort(byWeight), ...info.sort(byWeight)].slice(0, MAX_FINDINGS).map(({ weight: _weight, ...finding }) => finding);
}
