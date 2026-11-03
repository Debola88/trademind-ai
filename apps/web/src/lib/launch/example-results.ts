// The strategies tested while building the product, shown on the landing page
// as an honest example of what a report says. The numbers come from the saved
// walk-forward reports in docs/validation (2 November 2026); a test checks the
// two that are also presets stay in step with them.

export type ExampleResult = {
  name: string;
  /** What was tested, in plain words. */
  scope: string;
  trades: number;
  avgR: number;
  winRatePct: number;
  profitFactor: number;
  note?: string;
};

export const EXAMPLE_RESULTS: ExampleResult[] = [
  {
    name: "Trend pullback",
    scope: "Hourly, 4 pairs",
    trades: 216,
    avgR: -0.09,
    winRatePct: 36,
    profitFactor: 0.86,
  },
  {
    name: "Top-down structure",
    scope: "Hourly, 4 pairs",
    trades: 31,
    avgR: -0.27,
    winRatePct: 16,
    profitFactor: 0.69,
    note: "Too few trades to judge",
  },
  {
    name: "50 EMA breakout, swing",
    scope: "Hourly, 4 pairs",
    trades: 341,
    avgR: -0.24,
    winRatePct: 25,
    profitFactor: 0.62,
  },
  {
    name: "50 EMA breakout, day",
    scope: "15-minute, EUR/USD and GBP/USD",
    trades: 949,
    avgR: -0.29,
    winRatePct: 27,
    profitFactor: 0.53,
  },
];
