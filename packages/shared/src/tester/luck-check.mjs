// "Could this result just be luck, given how many things you tried?"
//
// Try enough variations of a strategy and one will look good by chance. The
// plain test of "is the average trade above zero" assumes you tried once. This
// adds the tries back: the chance that at least one of N variations looks this
// good when none has any real edge, 1 - (1 - p)^N (Šidák). The variations are
// not independent (they share most rules), so the true figure is lower than
// this one; it is a cautious upper bound, not an exact probability.

function erf(x) {
  // Abramowitz and Stegun 7.1.26, accurate to about 1.5e-7.
  const sign = x < 0 ? -1 : 1;
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return sign * y;
}

export const normalCdf = (z) => 0.5 * (1 + erf(z / Math.SQRT2));

/**
 * @param {{ avgR: number|null, stdR: number|null, trades: number, tries: number }} input
 * @returns {null | { t: number, pSingle: number, pAdjusted: number, tries: number, verdict: "holds" | "could_be_luck" | "no_edge" }}
 */
export function luckCheck({ avgR, stdR, trades, tries }) {
  if (avgR === null || stdR === null || !(stdR > 0) || !(trades >= 10)) return null;
  const n = Math.max(1, Math.floor(tries));
  const t = avgR / (stdR / Math.sqrt(trades));
  const pSingle = 1 - normalCdf(t);
  const pAdjusted = 1 - Math.pow(1 - pSingle, n);
  return {
    t,
    pSingle,
    pAdjusted,
    tries: n,
    verdict: avgR <= 0 ? "no_edge" : pAdjusted < 0.05 ? "holds" : "could_be_luck",
  };
}
