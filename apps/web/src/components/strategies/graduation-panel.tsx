"use client";

import { useEffect, useState } from "react";
import { Check, Circle } from "lucide-react";
import type { Graduation } from "@trademind/shared/strategy-runner/graduation";

/** The way from a test to real money: three steps, and the size limit until they are done. */
export function GraduationPanel({ strategyId, maxRiskPercent, onStatus }: { strategyId: string; maxRiskPercent: number; onStatus?: (blocked: boolean, ceiling: number | null) => void }) {
  const [state, setState] = useState<{ graduation: Graduation; exempt: boolean } | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/strategies/graduation?strategy=${encodeURIComponent(strategyId)}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { graduation: Graduation; exempt: boolean } | null) => {
        if (!cancelled && body) setState(body);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [strategyId]);

  const ceiling = state && !state.exempt ? state.graduation.maxRiskPercent : null;
  const blocked = ceiling !== null && maxRiskPercent > ceiling;
  useEffect(() => {
    onStatus?.(blocked, ceiling);
  }, [blocked, ceiling, onStatus]);

  if (!state) return null;
  const { graduation, exempt } = state;
  return (
    <section className="rounded-md border border-zinc-800 bg-zinc-950/60 p-3" aria-label="Progress towards live trading">
      <p className="text-[11px] font-medium text-zinc-200">Progress towards live trading</p>
      <ul className="mt-2 space-y-1.5">
        {graduation.steps.map((step) => (
          <li key={step.id} className="flex gap-2 text-[11px] leading-4">
            {step.done ? <Check size={13} className="mt-0.5 shrink-0 text-emerald-400" aria-label="Done" /> : <Circle size={13} className="mt-0.5 shrink-0 text-zinc-600" aria-label="Not done" />}
            <span>
              <span className={step.done ? "text-zinc-200" : "text-zinc-400"}>{step.label}</span>
              <span className="block text-zinc-500">{step.detail}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className={`mt-2 text-[11px] leading-4 ${blocked ? "text-amber-200" : "text-zinc-400"}`}>
        {exempt ? "You are exempt from the small-size limit as the owner." : blocked ? `${graduation.message} Lower Max risk per trade to ${graduation.maxRiskPercent}% or less to start.` : graduation.message}
      </p>
    </section>
  );
}
