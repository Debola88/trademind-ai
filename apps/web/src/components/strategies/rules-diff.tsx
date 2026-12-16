"use client";

import { validateStrategy } from "@trademind/shared/strategy-dsl/schema";
import { describeStrategy } from "@/lib/builder/definition";

function sentences(definition: unknown): string[] | null {
  const checked = validateStrategy(definition, { crossMarket: true });
  return checked.valid ? describeStrategy(checked.definition) : null;
}

/** Rules as plain sentences, numbered, for reading at a glance. */
export function RulesList({ definition }: { definition: unknown }) {
  const lines = sentences(definition);
  if (!lines) return <p className="text-[11px] text-rose-200">These rules could not be read.</p>;
  return (
    <ol className="space-y-1.5 text-[12px] leading-5 text-zinc-200">
      {lines.map((line, index) => (
        <li key={`${index}-${line}`} className="grid grid-cols-[1.5rem_1fr] gap-1">
          <span className="font-mono text-[10px] leading-5 text-zinc-500 tabular-nums">{index + 1}.</span>
          <span>{line}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * What publishing would change: rules that would be removed and added, written
 * as the same sentences the rules page shows. Unchanged rules are not repeated.
 */
export function RulesDiff({ running, saved }: { running: unknown; saved: unknown }) {
  const before = sentences(running) ?? [];
  const after = sentences(saved) ?? [];
  const removed = before.filter((line) => !after.includes(line));
  const added = after.filter((line) => !before.includes(line));
  if (removed.length === 0 && added.length === 0) {
    return <p className="text-[11px] text-zinc-400">The saved rules read the same as the running ones; only formatting differs.</p>;
  }
  return (
    <ul className="space-y-1 font-mono text-[11px] leading-5">
      {removed.map((line) => (
        <li key={`-${line}`} className="flex gap-2 rounded bg-rose-500/[0.07] px-2 py-1 text-rose-100">
          <span aria-label="Removed" className="select-none text-rose-300">−</span>
          <span className="font-sans">{line}</span>
        </li>
      ))}
      {added.map((line) => (
        <li key={`+${line}`} className="flex gap-2 rounded bg-emerald-500/[0.07] px-2 py-1 text-emerald-100">
          <span aria-label="Added" className="select-none text-emerald-300">+</span>
          <span className="font-sans">{line}</span>
        </li>
      ))}
    </ul>
  );
}
