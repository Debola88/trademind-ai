import type { StrategyPreset } from "./presets.mjs";

/** Server only: the Pro-only presets with their rules. */
export declare const PRO_PRESETS: readonly StrategyPreset[];
export declare function getProPreset(id: string): StrategyPreset | null;
/** The Pro-only preset these rules are (whatever their name or risk), or null. */
export declare function proPresetFor(definition: unknown): StrategyPreset | null;
/** Why an account on this plan may not use these rules (a Pro-only preset's rules), or null when it may. */
export declare function presetPlanBlock(planId: string, definition: unknown): string | null;
