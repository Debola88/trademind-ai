import { presetPlanBlock } from "@trademind/shared/strategy-dsl/pro-presets";

/**
 * A saved strategy (or past test) as an account without Pro may see it: when
 * its rules are a Pro-only preset (saved during a trial, say), the rules are
 * withheld and it is marked locked. The name stays, so it can still be deleted.
 */
export function withProLock<T extends { definition: unknown }>(item: T, planId: string): T & { locked?: string } {
  const reason = presetPlanBlock(planId, item.definition);
  return reason ? { ...item, definition: null, locked: reason } : item;
}
