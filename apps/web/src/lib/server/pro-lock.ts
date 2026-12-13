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

export { planLockMessage } from "@trademind/api/lib/tester-store";
import { planLockMessage } from "@trademind/api/lib/tester-store";

/** The same, for a strategy marked locked in a list: the rules are withheld. */
export function withPlanLock<T extends { id: string; definition: unknown }>(item: T, locked: Set<string>, allowance: number): T & { locked?: string; planLocked?: true } {
  return locked.has(item.id) ? { ...item, definition: null, locked: planLockMessage(allowance), planLocked: true } : item;
}
