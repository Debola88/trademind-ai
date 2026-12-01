/**
 * Exponential moving average of the closes, seeded with the simple average of
 * the first `period` closes; null until that many candles exist.
 */
export function ema(closes: number[], period: number): Array<number | null> {
  const k = 2 / (period + 1);
  const out: Array<number | null> = [];
  let value: number | null = null;
  closes.forEach((close, index) => {
    if (index < period - 1) {
      out.push(null);
      return;
    }
    value = value === null ? closes.slice(0, period).reduce((sum, item) => sum + item, 0) / period : close * k + value * (1 - k);
    out.push(value);
  });
  return out;
}
