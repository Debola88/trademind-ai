export declare const PROBATION_MAX_RISK_PERCENT: number;
export type GraduationStep = { id: "tested" | "forward" | "onTrack"; label: string; done: boolean; detail: string };
export type Graduation = {
  steps: GraduationStep[];
  graduated: boolean;
  forwardTrades: number;
  level: string;
  maxRiskPercent: number | null;
  message: string;
};
export declare function graduationStatus(input: {
  backtest: { avgR: number | null; stdR: number | null; ciLowR?: number | null } | null;
  forwardR: number[];
}): Graduation;
export declare function probationRefusal(maxRiskPercent: number, status: Graduation): string | null;
