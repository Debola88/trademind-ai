type Rates = Record<string, number>;

export function calculatePaperTradeRiskUsd(options: {
  symbol: string;
  sizeLots: number;
  entry: number;
  stop: number;
  rates?: Rates;
}): number;

/** Lots that risk at most maxRiskUsd; 0 when below the instrument's minimum size. */
export function calculateRiskBasedLotSize(options: {
  symbol: string;
  entry: number;
  stop: number;
  maxRiskUsd: number;
  lotStep?: number;
  rates?: Rates;
}): number;

export function calculatePaperTradePnl(options: {
  symbol: string;
  side: "Long" | "Short";
  sizeLots: number;
  entry: number;
  price: number;
  rates?: Rates;
}): number;
