export type ExitReason = "Stop" | "Target" | "Rule exit" | "Time stop" | "Weekend close";

export declare function exitForCandle(input: {
  trade: { direction: "BUY" | "SELL"; stopLoss: number; takeProfit: number | null };
  candle: { open: number; high: number; low: number; close: number };
  heldCandles: number;
  ruleExit: boolean;
  timeStopCandles: number | null;
  weekendClose: boolean;
}): { reason: ExitReason; price: number } | null;
