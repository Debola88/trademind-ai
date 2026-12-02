export declare const FORWARD_TEST_TARGET_TRADES: number;

type Stats = { trades: number | null; avgR: number | null; winRatePct: number | null; profitFactor: number | null };

export type ForwardTestReport = {
  targetTrades: number;
  /** 0 to 1: closed trades towards the target. */
  progress: number;
  live: Stats & { trades: number; totalR: number };
  backtest: (Stats & { ciLowR: number | null; ciHighR: number | null }) | null;
  verdict: string;
  tone: "positive" | "negative" | "neutral";
};

export declare function forwardTestReport(
  backtest: { trades?: number | null; avgR: number | null; stdR: number | null; ciLowR?: number | null; ciHighR?: number | null; winRatePct?: number | null; profitFactor?: number | null } | null,
  liveR: number[],
): ForwardTestReport;
