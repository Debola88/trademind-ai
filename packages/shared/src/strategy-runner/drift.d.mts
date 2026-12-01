export declare const DRIFT_MIN_TRADES: number;
export declare const DRIFT_Z_LIMIT: number;

export type DriftResult = {
  status: "untested" | "too-few-trades" | "ok" | "drifted";
  trades: number;
  totalR: number;
  expectedR: number | null;
  z: number | null;
};

export declare function liveDrift(
  backtest: { avgR: number | null; stdR: number | null },
  liveR: number[],
  options?: { minTrades?: number; zLimit?: number },
): DriftResult;

export declare function driftReason(drift: { trades: number; totalR: number; expectedR: number | null }): string;
