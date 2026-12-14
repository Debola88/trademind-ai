export type TradeToExplain = {
  symbol: string;
  side: "Long" | "Short";
  entry: number;
  stop: number;
  target: number | null;
  current: number;
  status: "OPEN" | "CLOSED";
  pnl: number;
  riskUsd: number | null;
  exitReason: string | null;
  openedAt: string;
  closedAt: string | null;
};
export declare function explainTrade(trade: TradeToExplain): Array<{ kind: "result" | "why" | "note"; text: string }>;
