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

/** How a preset did on one market in testing. */
export type PresetMarket = { symbol: string; trades: number; winRatePct: number; avgR: number };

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
  /** Pro presets, for Pro accounts only: tested results per market, best first, and what to avoid. */
  markets?: PresetMarket[];
  avoid?: string;
};

export declare const STRATEGY_PRESETS: readonly StrategyPreset[];
export declare const OFFICIAL_PRESET_IDS: readonly string[];
export declare const PRO_PRESET_IDS: readonly string[];
/** A Pro-only preset as the browser sees it: no rules (those come from the server, for Pro accounts). */
export type ProPresetListing = Omit<StrategyPreset, "definition"> & { plan: "pro" };
export declare const PRO_PRESET_LISTING: readonly ProPresetListing[];
export declare function getPreset(id: string): StrategyPreset | null;
