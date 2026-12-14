// "What would this have meant for an account of my size?"
//
// Takes the R multiple of each trade in a test (decoded from the report's
// trade log) and replays them at a chosen account size and risk per trade:
//  - the actual months of the test, in order, so the worst real month is shown;
//  - thousands of reshuffled years built from the same trades, so luck is
//    shown as a range rather than a single path.
// Risk is a percentage of the balance at the time of each trade (compounding).
// Costs are already inside each trade's R. It is arithmetic on past trades,
// not a forecast.

const MONTH_MS = 30.44 * 86_400_000;

export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * sorted.length)))];

/** The calendar months of a test, each as the trades that closed in it, oldest first. */
function monthsOf(trades) {
  const byMonth = new Map();
  for (const trade of [...trades].sort((a, b) => a.exitMs - b.exitMs)) {
    const d = new Date(trade.exitMs);
    const key = d.getUTCFullYear() * 12 + d.getUTCMonth();
    if (!byMonth.has(key)) byMonth.set(key, []);
    byMonth.get(key).push(trade.r);
  }
  return [...byMonth.entries()].sort((a, b) => a[0] - b[0]).map(([, rs]) => rs);
}

/**
 * @param {{ trades: Array<{ entryMs: number, exitMs: number, r: number }>, balance: number, riskPercent: number, drawdownLimitPct?: number, runs?: number, seed?: number }} input
 */
export function accountSimulation({ trades, balance, riskPercent, drawdownLimitPct = 20, runs = 2000, seed = 7 }) {
  const usable = trades.filter((trade) => Number.isFinite(trade.r) && Number.isFinite(trade.exitMs));
  if (usable.length < 10 || !(balance > 0) || !(riskPercent > 0)) return null;
  const step = (equity, r) => equity * Math.max(0, 1 + (r * riskPercent) / 100);

  // What actually happened, month by month, with each month starting from the balance.
  const months = monthsOf(usable);
  const monthReturns = months.map((rs) => (rs.reduce((equity, r) => step(equity, r), 1) - 1) * 100);
  const worstActual = Math.min(...monthReturns);
  const first = Math.min(...usable.map((trade) => trade.entryMs));
  const last = Math.max(...usable.map((trade) => trade.exitMs));
  // At least as many months as the test touched, so a test that straddles month ends is not over-counted.
  const spanMonths = Math.max(1, months.length, (last - first) / MONTH_MS);
  const perMonth = Math.max(1, Math.round(usable.length / spanMonths));

  // A year of reshuffled trades, many times over.
  const random = seeded(seed);
  const ends = [];
  const worstMonths = [];
  const drawdowns = [];
  let hitLimit = 0;
  let halved = 0;
  let down = 0;
  for (let run = 0; run < runs; run += 1) {
    let equity = 1;
    let peak = 1;
    let maxDrawdown = 0;
    let worst = Infinity;
    for (let month = 0; month < 12; month += 1) {
      const start = equity;
      for (let i = 0; i < perMonth; i += 1) {
        equity = step(equity, usable[Math.floor(random() * usable.length)].r);
        peak = Math.max(peak, equity);
        maxDrawdown = Math.max(maxDrawdown, (peak - equity) / peak);
      }
      worst = Math.min(worst, (equity / start - 1) * 100);
    }
    ends.push(equity);
    worstMonths.push(worst);
    drawdowns.push(maxDrawdown * 100);
    if (maxDrawdown * 100 >= drawdownLimitPct) hitLimit += 1;
    if (equity <= 0.5) halved += 1;
    if (equity < 1) down += 1;
  }
  ends.sort((a, b) => a - b);
  worstMonths.sort((a, b) => a - b);
  drawdowns.sort((a, b) => a - b);
  const money = (factor) => Math.round(balance * factor);
  return {
    balance,
    riskPercent,
    tradesPerMonth: perMonth,
    monthsTested: months.length,
    /** The worst real month of the test, as a percentage and in money on this balance. */
    worstActualMonthPct: worstActual,
    worstActualMonthMoney: Math.round((balance * worstActual) / 100),
    /** Across reshuffled years: the worst month of the year was this bad or worse in 1 year in 20. */
    badMonthPct: pct(worstMonths, 0.05),
    badMonthMoney: Math.round((balance * pct(worstMonths, 0.05)) / 100),
    /** After 12 months: typical, bad (1 in 20) and good (1 in 20) outcomes in money. */
    yearMedian: money(pct(ends, 0.5)),
    yearBad: money(pct(ends, 0.05)),
    yearGood: money(pct(ends, 0.95)),
    typicalDrawdownPct: pct(drawdowns, 0.5),
    drawdownLimitPct,
    chanceHitDrawdownLimitPct: (hitLimit / runs) * 100,
    chanceHalvedPct: (halved / runs) * 100,
    chanceDownAfterYearPct: (down / runs) * 100,
    runs,
  };
}
