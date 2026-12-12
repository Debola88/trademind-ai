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
  /** One of the platform's official strategies. */
  official?: boolean;
  /** Only accounts on this plan may load it. */
  plan?: "pro";
  historicalResult: PresetResult;
  definition: StrategyDefinition;
};

export declare const STRATEGY_PRESETS: readonly StrategyPreset[];
export declare const OFFICIAL_PRESET_IDS: readonly string[];
export declare const PRO_PRESET_IDS: readonly string[];
export declare function getPreset(id: string): StrategyPreset | null;
/** Why an account on this plan may not use these rules (a Pro-only preset's rules), or null when it may. */
export declare function presetPlanBlock(planId: string, definition: unknown): string | null;
