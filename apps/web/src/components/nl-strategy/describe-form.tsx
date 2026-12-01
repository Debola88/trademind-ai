"use client";

import { useState } from "react";
import { Textarea } from "../ui/textarea";
import { Button } from "../ui/button";
import { EXAMPLE_DESCRIPTIONS } from "@/lib/nl-strategy/examples";

type Props = {
  onSubmit: (text: string) => void;
  busy: boolean;
  error: string;
  /** limit is null for admins (unlimited). */
  usage: { used: number; limit: number | null } | null;
  /** Set when changing a saved strategy rather than creating one. */
  editing?: { name: string };
};

export function DescribeForm({ onSubmit, busy, error, usage, editing }: Props) {
  const [text, setText] = useState("");
  const ready = text.trim().length >= 10;

  return (
    <div className="space-y-3">
      <label htmlFor="strategy-words" className="block text-[11px] text-zinc-300">
        {editing
          ? `Say what to change in “${editing.name}”. Everything you do not mention stays as it is.`
          : "Describe how you trade. Say what you look for before entering, where your stop goes, how you take profit, and any times you avoid."}
      </label>
      <Textarea
        id="strategy-words"
        value={text}
        onChange={(event) => setText(event.target.value.slice(0, 4000))}
        placeholder={editing ? "For example: only trade between 07:00 and 16:00 UTC, and move the target to 3R…" : "For example: I buy pullbacks to the 20 EMA on the 1-hour chart when the daily trend is up…"}
        className="min-h-36 text-[13px] leading-6"
        disabled={busy}
      />
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-zinc-500">
        <span className="font-mono tabular-nums">{text.length} / 4000</span>
        {usage && usage.limit !== null && <span>{Math.max(usage.limit - usage.used, 0)} of {usage.limit} left today · resets at 00:00 UTC</span>}
      </div>

      {!editing && (
        <details className="rounded-md border border-zinc-800 p-2.5">
          <summary className="cursor-pointer text-[11px] text-zinc-400 hover:text-zinc-200">Examples to start from</summary>
          <ul className="mt-2 space-y-1.5">
            {EXAMPLE_DESCRIPTIONS.map((example) => (
              <li key={example}>
                <button type="button" onClick={() => setText(example)} className="text-left text-[11px] leading-5 text-zinc-300 hover:text-brand-200">
                  {example}
                </button>
              </li>
            ))}
          </ul>
          </details>
      )}

      {error && <p className="rounded-md border border-rose-400/20 bg-rose-400/[0.05] px-3 py-2 text-[11px] text-rose-200" role="alert">{error}</p>}

      <div className="flex items-center gap-3">
        <Button size="sm" disabled={busy || !ready} onClick={() => onSubmit(text.trim())}>
          {busy ? "Reading your description…" : editing ? "Apply to the rules" : "Turn into rules"}
        </Button>
        {busy && <span className="text-[11px] text-zinc-500" aria-live="polite">Drafting the rules, then checking every one. This takes up to half a minute.</span>}
      </div>
    </div>
  );
}
