import type { StrategyDefinition } from "./schema.mjs";

export type PresetResult =
  | { tested: false }
  | {
      tested: true;
      period: string;
      outOfSampleTrades: number;
      avgR: number;
      ciLowR: number;
      ciHighR: number;
      winRatePct: number;
      profitFactor: number;
      passedGate: boolean;
    };

export type StrategyPreset = {
  id: string;
  name: string;
  summary: string;
  historicalResult: PresetResult;
  definition: StrategyDefinition;
};

export declare const STRATEGY_PRESETS: readonly StrategyPreset[];
export declare function getPreset(id: string): StrategyPreset | null;
