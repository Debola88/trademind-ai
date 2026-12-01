import type { StrategyDefinition } from "@trademind/shared/strategy-dsl/schema";

/** What POST /api/strategies/translate returns on success. */
export type Translation = {
  definition: StrategyDefinition;
  summary: string;
  assumptions: Array<{ phrase: string; interpretedAs: string; path: string }>;
  questions: Array<{ question: string; choices: Array<{ label: string; patch: unknown }> }>;
  unsupported: string[];
  mode: "create" | "edit";
  usage: { used: number; limit: number };
};
