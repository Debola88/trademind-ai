// Portfolio Lab: several tested strategies replayed as ONE account.
//
// A single strategy's report shows average R per trade. What a trader lives
// with is the account: how much it made per year, how deep it fell, the worst
// day, and whether losses arrive together. This replays the strategies' own
// tested trades in time order on one balance, with the same limits the
// platform applies live (a share of the balance risked per trade, a cap on
// open trades per strategy, optionally a cap for the whole account), then
// answers "how much should I risk?" by resampling the result.
//
// Estimates from closed-trade results: an open trade's floating loss is not
// modelled, so a real drawdown can be deeper by up to the risk of the trades
// open at that moment. Future trades will not repeat the tested ones exactly.

import { seededRandom, tradingDays } from "../prop/simulate.mjs";

const DAY_MS = 86_400_000;
const YEAR_MS = 365.25 * DAY_MS;

/**
 * @typedef {{ entryMs: number, exitMs: number, r: number }} LabTrade
 * @typedef {{ id: string, name: string, trades: LabTrade[] }} LabStrategy
 */

const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);
const monthKey = (ms) => new Date(ms).toISOString().slice(0, 7);
/** Monday of the week (UTC) a moment falls in. */
const weekKey = (ms) => {
  const date = new Date(ms);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
};

/**
 * Replays every strategy's trades on one balance.
 * @param {{ strategies: LabStrategy[], riskPct: number, maxOpenPerStrategy?: number, maxOpenTotal?: number | null, startingBalance?: number }} input
 */
export function replayPortfolio({ strategies, riskPct, maxOpenPerStrategy = 2, maxOpenTotal = null, startingBalance = 10_000 }) {
  const events = strategies
    .flatMap((strategy) => strategy.trades.map((trade) => ({ ...trade, strategyId: strategy.id })))
    .filter((trade) => Number.isFinite(trade.entryMs) && Number.isFinite(trade.exitMs) && Number.isFinite(trade.r) && trade.exitMs >= trade.entryMs)
    .sort((a, b) => a.entryMs - b.entryMs || a.exitMs - b.exitMs);
  if (events.length === 0 || !(riskPct > 0)) return null;

  let equity = startingBalance;
  let peak = startingBalance;
  let maxDrawdownPct = 0;
  let peakOpenRiskPct = 0;
  const open = [];
  const accepted = [];
  const curve = [{ timeMs: events[0].entryMs, equity }];
  const perStrategy = new Map(strategies.map((strategy) => [strategy.id, { taken: 0, skipped: 0, pnl: 0, wins: 0 }]));
  // Each closing day's result as a % of the balance at the start of that day.
  const daily = new Map();
  const closesByDay = new Map();

  const settle = (untilMs) => {
    open.sort((a, b) => a.exitMs - b.exitMs);
    while (open.length > 0 && open[0].exitMs <= untilMs) {
      const trade = open.shift();
      const pnl = trade.risk * trade.r;
      const day = dayKey(trade.exitMs);
      if (!daily.has(day)) daily.set(day, { startEquity: equity, pnl: 0 });
      daily.get(day).pnl += pnl;
      if (!closesByDay.has(day)) closesByDay.set(day, []);
      closesByDay.get(day).push({ strategyId: trade.strategyId, r: trade.r });
      equity += pnl;
      const stats = perStrategy.get(trade.strategyId);
      stats.pnl += pnl;
      if (trade.r > 0) stats.wins += 1;
      peak = Math.max(peak, equity);
      maxDrawdownPct = Math.max(maxDrawdownPct, ((peak - equity) / peak) * 100);
      curve.push({ timeMs: trade.exitMs, equity });
    }
  };

  for (const trade of events) {
    settle(trade.entryMs);
    const stats = perStrategy.get(trade.strategyId);
    const openForStrategy = open.filter((item) => item.strategyId === trade.strategyId).length;
    if (openForStrategy >= maxOpenPerStrategy || (maxOpenTotal !== null && open.length >= maxOpenTotal)) {
      stats.skipped += 1;
      continue;
    }
    const risk = equity * (riskPct / 100);
    open.push({ ...trade, risk });
    accepted.push(trade);
    stats.taken += 1;
    peakOpenRiskPct = Math.max(peakOpenRiskPct, (open.reduce((sum, item) => sum + item.risk, 0) / equity) * 100);
  }
  settle(Number.POSITIVE_INFINITY);

  const firstMs = events[0].entryMs;
  const lastMs = Math.max(...accepted.map((trade) => trade.exitMs));
  const years = Math.max((lastMs - firstMs) / YEAR_MS, 1 / 12);
  const totalReturnPct = (equity / startingBalance - 1) * 100;
  const dayPcts = [...daily.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, { startEquity, pnl }]) => ({ day, pct: (pnl / startEquity) * 100 }));
  const group = (keyOf) => {
    const totals = new Map();
    for (const { day, pct } of dayPcts) {
      const key = keyOf(Date.parse(`${day}T12:00:00Z`));
      totals.set(key, (totals.get(key) ?? 1) * (1 + pct / 100));
    }
    return [...totals.entries()].map(([key, growth]) => ({ key, pct: (growth - 1) * 100 }));
  };
  const weeks = group(weekKey);
  const months = group(monthKey);

  // Days on which two or more trades closed at a loss: the losses that come together.
  const lossClusters = [...closesByDay.entries()]
    .map(([day, closes]) => ({ day, losses: closes.filter((close) => close.r < 0), pct: dayPcts.find((item) => item.day === day)?.pct ?? 0 }))
    .filter((item) => item.losses.length >= 2)
    .sort((a, b) => a.pct - b.pct);

  return {
    startingBalance,
    endingBalance: equity,
    totalReturnPct,
    perYearPct: ((equity / startingBalance) ** (1 / years) - 1) * 100,
    years,
    maxDrawdownPct,
    worstDayPct: Math.min(0, ...dayPcts.map((item) => item.pct)),
    worstWeekPct: Math.min(0, ...weeks.map((item) => item.pct)),
    worstMonthPct: Math.min(0, ...months.map((item) => item.pct)),
    bestMonthPct: Math.max(0, ...months.map((item) => item.pct)),
    losingMonths: months.filter((item) => item.pct < 0).length,
    months: months.length,
    monthly: months,
    peakOpenRiskPct,
    tradesTaken: accepted.length,
    tradesSkipped: events.length - accepted.length,
    lossClusters: { count: lossClusters.length, worst: lossClusters.slice(0, 5).map((item) => ({ day: item.day, losses: item.losses.length, strategyIds: [...new Set(item.losses.map((loss) => loss.strategyId))], pct: item.pct })) },
    strategies: strategies.map((strategy) => {
      const stats = perStrategy.get(strategy.id);
      return { id: strategy.id, name: strategy.name, taken: stats.taken, skipped: stats.skipped, winRatePct: stats.taken ? (stats.wins / stats.taken) * 100 : null, contributionPct: (stats.pnl / startingBalance) * 100 };
    }),
    correlation: correlationMatrix(strategies, accepted, firstMs, lastMs),
    curve,
    accepted,
  };
}

/**
 * How closely the strategies' daily results move together (Pearson, -1 to 1),
 * over every weekday of the replay, counting a quiet day as 0 R.
 */
export function correlationMatrix(strategies, trades, firstMs, lastMs) {
  const ids = strategies.map((strategy) => strategy.id);
  const firstDay = Math.floor(firstMs / DAY_MS);
  const lastDay = Math.floor(lastMs / DAY_MS);
  const days = [];
  for (let day = firstDay; day <= lastDay; day += 1) {
    const weekday = new Date(day * DAY_MS).getUTCDay();
    if (weekday !== 0 && weekday !== 6) days.push(day);
  }
  const index = new Map(days.map((day, position) => [day, position]));
  const series = new Map(ids.map((id) => [id, new Array(days.length).fill(0)]));
  for (const trade of trades) {
    const position = index.get(Math.floor(trade.exitMs / DAY_MS));
    if (position !== undefined) series.get(trade.strategyId)[position] += trade.r;
  }
  return ids.map((a) => ids.map((b) => (a === b ? 1 : pearson(series.get(a), series.get(b)))));
}

function pearson(x, y) {
  const n = x.length;
  if (n < 3) return null;
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / n;
  const mx = mean(x);
  const my = mean(y);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i += 1) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

export const SIZING_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];
/** Weeks of trading days are resampled together, so losing streaks stay together. */
const BLOCK_DAYS = 5;
const TRADING_DAYS_PER_YEAR = 252;

/**
 * How much to risk per trade. Resamples the replay's own trading days (in
 * week-long blocks) into many possible years, at each risk step, and reports
 * the chance the drawdown stays within the trader's limit. Recommends the
 * largest step that keeps that chance at or above `confidence`.
 * @param {{ trades: LabTrade[], maxDrawdownPct: number, confidence?: number, paths?: number, horizonDays?: number, seed?: number, steps?: number[] }} input
 */
export function sizingAdvice({ trades, maxDrawdownPct, confidence = 0.95, paths = 2000, horizonDays = TRADING_DAYS_PER_YEAR, seed = 1, steps = SIZING_STEPS }) {
  const days = tradingDays(trades.map((trade) => ({ exitMs: trade.exitMs, r: trade.r })), 0);
  if (days.length < 20 || !(maxDrawdownPct > 0)) return null;
  const dayR = days.map((results) => results.reduce((sum, r) => sum + r, 0));
  const rows = steps.map((riskPct) => {
    const random = seededRandom(seed);
    const drawdowns = [];
    const returns = [];
    let withinLimit = 0;
    for (let path = 0; path < paths; path += 1) {
      let equity = 1;
      let peak = 1;
      let worst = 0;
      let block = [];
      for (let day = 0; day < horizonDays; day += 1) {
        if (block.length === 0) {
          const start = Math.floor(random() * dayR.length);
          for (let offset = 0; offset < BLOCK_DAYS; offset += 1) block.push(dayR[(start + offset) % dayR.length]);
        }
        equity *= Math.max(0, 1 + (block.shift() * riskPct) / 100);
        peak = Math.max(peak, equity);
        worst = Math.max(worst, ((peak - equity) / peak) * 100);
      }
      drawdowns.push(worst);
      returns.push((equity - 1) * 100);
      if (worst <= maxDrawdownPct) withinLimit += 1;
    }
    drawdowns.sort((a, b) => a - b);
    returns.sort((a, b) => a - b);
    const at = (sorted, share) => sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))];
    return {
      riskPct,
      chanceWithinLimitPct: (withinLimit / paths) * 100,
      medianYearPct: at(returns, 0.5),
      badYearPct: at(returns, 0.05),
      medianDrawdownPct: at(drawdowns, 0.5),
      badDrawdownPct: at(drawdowns, 0.95),
      lossYearChancePct: (returns.filter((value) => value < 0).length / paths) * 100,
    };
  });
  const safe = rows.filter((row) => row.chanceWithinLimitPct >= confidence * 100);
  return { rows, recommended: safe.length > 0 ? safe[safe.length - 1] : null, tradingDays: days.length, confidence };
}
