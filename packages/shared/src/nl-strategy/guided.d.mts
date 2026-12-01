export type GuidedStep = {
  id: "timeframe" | "trend" | "entry" | "stop" | "target" | "session";
  title: string;
  options: ReadonlyArray<{ id: string; label: string; hint: string }>;
};

export type GuidedAnswers = {
  timeframe: string;
  trend: string;
  entry: string;
  stop: string;
  target: string;
  session: string;
  riskPercent: number;
  maxDailyLosses: number | null;
  flatForWeekend: boolean;
};

export declare const GUIDED_STEPS: readonly GuidedStep[];
export declare const DEFAULT_ANSWERS: Readonly<GuidedAnswers>;
export declare function buildGuidedStrategy(answers: Partial<GuidedAnswers>): import("../strategy-dsl/schema.mjs").StrategyDefinition;
