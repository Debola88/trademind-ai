export function calculatePaperTradeRiskUsd(options: {
  symbol: string;
  sizeLots: number;
  entry: number;
  stop: number;
}): number;

export function calculatePaperTradePnl(options: {
  symbol: string;
  side: "Long" | "Short";
  sizeLots: number;
  entry: number;
  price: number;
}): number;
