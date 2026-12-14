// How a tested strategy behaved through well-known stress periods.
//
// The test already covers all the history the plan allows, so no re-run is
// needed: the trades of the test that fall inside each period are summed from
// the report's trade log. Dates are approximate (a stress period has no exact
// start or end). A period the test's trades do not span is reported as not
// covered, never as "fine".

export const CRISES = Object.freeze([
  { id: "volmageddon-2018", label: "Volatility spike, Feb 2018", from: "2018-02-02", to: "2018-02-14" },
  { id: "selloff-2018", label: "Year-end sell-off, Q4 2018", from: "2018-10-01", to: "2018-12-31" },
  { id: "covid-2020", label: "Covid crash, Feb to Apr 2020", from: "2020-02-20", to: "2020-04-30" },
  { id: "rates-2022", label: "Rate-hike dollar surge, Jun to Oct 2022", from: "2022-06-01", to: "2022-10-31" },
  { id: "minibudget-2022", label: "UK mini-budget, Sep to Oct 2022", from: "2022-09-23", to: "2022-10-14" },
  { id: "banks-2023", label: "Bank stress (SVB), Mar 2023", from: "2023-03-08", to: "2023-03-31" },
  { id: "yen-2024", label: "Yen carry-trade unwind, Aug 2024", from: "2024-08-01", to: "2024-08-15" },
  { id: "tariffs-2025", label: "Tariff shock, Apr 2025", from: "2025-04-02", to: "2025-04-30" },
]);

const DAY = 86_400_000;

/**
 * @param {Array<{ entryMs: number, exitMs: number, r: number }>} trades  the test's closed trades
 * @returns {{ spanned: boolean, rows: Array<{ id, label, from, to, status: "covered" | "partly" | "not_covered", trades: number, totalR: number|null, avgR: number|null, worstDropR: number|null, verdict: "held_up" | "struggled" | "no_trades" | "not_covered" }> }}
 */
export function crisisReplay(trades) {
  const usable = trades.filter((trade) => Number.isFinite(trade.entryMs) && Number.isFinite(trade.exitMs) && Number.isFinite(trade.r));
  if (usable.length === 0) return { spanned: false, rows: [] };
  const first = Math.min(...usable.map((trade) => trade.entryMs));
  const last = Math.max(...usable.map((trade) => trade.exitMs));
  const rows = CRISES.map((crisis) => {
    const from = Date.parse(`${crisis.from}T00:00:00Z`);
    const to = Date.parse(`${crisis.to}T00:00:00Z`) + DAY;
    // Covered when the test's trades span the whole period; partly when they overlap only some of it.
    const status = first <= from && last >= to ? "covered" : first < to && last > from ? "partly" : "not_covered";
    if (status === "not_covered") return { ...crisis, status, trades: 0, totalR: null, avgR: null, worstDropR: null, verdict: "not_covered" };
    const inside = usable.filter((trade) => trade.exitMs >= from && trade.exitMs < to).sort((a, b) => a.exitMs - b.exitMs);
    if (inside.length === 0) return { ...crisis, status, trades: 0, totalR: 0, avgR: null, worstDropR: 0, verdict: "no_trades" };
    let total = 0;
    let peak = 0;
    let worst = 0;
    for (const trade of inside) {
      total += trade.r;
      peak = Math.max(peak, total);
      worst = Math.min(worst, total - peak);
    }
    const avgR = total / inside.length;
    return { ...crisis, status, trades: inside.length, totalR: total, avgR, worstDropR: worst, verdict: total < 0 && inside.length >= 3 ? "struggled" : "held_up" };
  });
  return { spanned: rows.some((row) => row.status !== "not_covered"), rows };
}
