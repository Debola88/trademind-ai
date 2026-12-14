export type AccountSimulation = {
  balance: number;
  riskPercent: number;
  tradesPerMonth: number;
  monthsTested: number;
  worstActualMonthPct: number;
  worstActualMonthMoney: number;
  badMonthPct: number;
  badMonthMoney: number;
  yearMedian: number;
  yearBad: number;
  yearGood: number;
  typicalDrawdownPct: number;
  drawdownLimitPct: number;
  chanceHitDrawdownLimitPct: number;
  chanceHalvedPct: number;
  chanceDownAfterYearPct: number;
  runs: number;
};
export declare function seeded(seed: number): () => number;
export declare function accountSimulation(input: {
  trades: Array<{ entryMs: number; exitMs: number; r: number }>;
  balance: number;
  riskPercent: number;
  drawdownLimitPct?: number;
  runs?: number;
  seed?: number;
}): AccountSimulation | null;
