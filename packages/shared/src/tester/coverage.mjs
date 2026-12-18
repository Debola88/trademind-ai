// What a test actually covers. A go-live check is passed on the markets that were tested together, so a
// strategy that passed on gold says nothing about EUR/USD. These helpers compare the markets a strategy
// runs on with the markets its latest test covered, and with how each of those markets did.

/**
 * @param {Array<{ market: string, avgR: number | null, trades: number }>} byMarket  per-market results of the test
 * @param {string[]} instruments  the markets the strategy runs (or is about to run) on
 * @returns {{ tested: string[], untested: string[], losing: string[], thin: string[] }}
 */
export function testCoverage(byMarket, instruments) {
  const results = new Map((byMarket ?? []).map((row) => [row.market, row]));
  const tested = instruments.filter((symbol) => results.has(symbol));
  return {
    tested,
    untested: instruments.filter((symbol) => !results.has(symbol)),
    // Tested, but lost money (or made nothing) in that test.
    losing: tested.filter((symbol) => {
      const avg = results.get(symbol)?.avgR;
      return avg !== null && avg !== undefined && avg <= 0;
    }),
    // Tested on too few trades to say anything.
    thin: tested.filter((symbol) => (results.get(symbol)?.trades ?? 0) < 20),
  };
}

/** One sentence for a person: which markets the pass covers and which it does not. */
export function describeCoverage(coverage, { passed }) {
  const parts = [];
  if (coverage.untested.length > 0) parts.push(`${coverage.untested.join(", ")} ${coverage.untested.length === 1 ? "was" : "were"} not in the test`);
  if (coverage.losing.length > 0) parts.push(`${coverage.losing.join(", ")} lost money in the test`);
  if (coverage.thin.length > 0) parts.push(`${coverage.thin.join(", ")} had under 20 trades in the test`);
  if (parts.length === 0) return passed ? "The test covers every market it runs on." : "";
  return `${parts.join("; ")}.`;
}
