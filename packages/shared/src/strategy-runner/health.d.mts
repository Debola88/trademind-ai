export type HealthLevel = "signals" | "untested" | "waiting" | "early" | "on_track" | "watch" | "off_track";

export type StrategyHealth = {
  level: HealthLevel;
  label: string;
  reason: string;
  trades: number;
  targetTrades: number;
  totalR: number;
  avgR: number | null;
  testAvgR: number | null;
  expectedR: number | null;
  z: number | null;
};

export type HealthPoint = { n: number; live: number; expected: number; low: number; high: number };

export declare const HEALTH_WATCH_Z: number;
export declare const HEALTH_CURVE_POINTS: number;
export declare function strategyHealth(
  backtest: { avgR: number | null; stdR: number | null; ciLowR?: number | null } | null,
  liveR: number[],
  deployment: { mode: "signals" | "paper" | "broker" },
): StrategyHealth;
export declare function healthCurve(
  backtest: { avgR: number | null; stdR: number | null } | null,
  liveR: number[],
): HealthPoint[];
