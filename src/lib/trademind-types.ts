export type PageId =
  | "overview"
  | "market-analysis"
  | "ai-signals"
  | "strategy-builder"
  | "backtesting"
  | "paper-trading"
  | "trade-history"
  | "settings";

export type Signal = {
  pair: string;
  direction: "BUY" | "SELL" | "WAIT";
  probability: number;
  timeframe: string;
  passed: number;
  total: number;
  rr: string;
  regime: string;
  note: string;
  time: string;
};

export type Position = {
  pair: string;
  side: "Long" | "Short";
  entry: string;
  current: string;
  stop: string;
  target: string;
  pnl: number;
};

export type MarketCandle = {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
};

export type MarketDataResponse = {
  symbol: string;
  interval: string;
  source: string;
  updatedAt: string;
  current: number;
  candles: MarketCandle[];
};
