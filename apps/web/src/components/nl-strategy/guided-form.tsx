"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { DEFAULT_ANSWERS, GUIDED_STEPS, buildGuidedStrategy, type GuidedAnswers } from "@trademind/shared/nl-strategy/guided";
import type { StrategyDefinition } from "@trademind/shared/strategy-dsl/schema";
import { Button, cn } from "../ui/button";

/** Six questions, one at a time, each answer a card. No AI involved. */
export function GuidedForm({ onBuilt }: { onBuilt: (definition: StrategyDefinition) => void }) {
  const [answers, setAnswers] = useState<GuidedAnswers>({ ...DEFAULT_ANSWERS });
  const [stepIndex, setStepIndex] = useState(0);
  const step = GUIDED_STEPS[stepIndex];
  const last = stepIndex === GUIDED_STEPS.length - 1;

  return (
    <div>
      <ol className="mb-4 flex flex-wrap gap-1" aria-label="Steps">
        {GUIDED_STEPS.map((item, index) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => setStepIndex(index)}
              aria-current={index === stepIndex ? "step" : undefined}
              className={cn(
                "flex items-center gap-1.5 rounded px-2 py-1 text-[10px]",
                index === stepIndex ? "bg-zinc-800 text-zinc-100" : index < stepIndex ? "text-zinc-300" : "text-zinc-500",
              )}
            >
              <span className="font-mono tabular-nums">{index + 1}</span>
              {index < stepIndex && <Check size={10} aria-hidden="true" />}
            </button>
          </li>
        ))}
      </ol>

      <fieldset>
        <legend className="mb-3 text-[13px] font-medium text-zinc-100">{step.title}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {step.options.map((option) => {
            const selected = answers[step.id] === option.id;
            return (
              <label
                key={option.id}
                className={cn(
                  "flex cursor-pointer gap-3 rounded-lg border p-3 transition-colors",
                  selected ? "border-brand-300/50 bg-brand-300/[0.04]" : "border-zinc-800 hover:border-zinc-700",
                )}
              >
                <input
                  type="radio"
                  name={step.id}
                  value={option.id}
                  checked={selected}
                  onChange={() => setAnswers((current) => ({ ...current, [step.id]: option.id }))}
                  className="mt-0.5 h-3.5 w-3.5 accent-brand-300"
                />
                <span>
                  <span className="block text-[12px] text-zinc-100">{option.label}</span>
                  {option.hint && <span className="mt-0.5 block text-[11px] leading-4 text-zinc-500">{option.hint}</span>}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {last && (
        <div className="mt-4 grid gap-3 rounded-lg border border-zinc-800 p-3 sm:grid-cols-3">
          <label className="text-[11px] text-zinc-400">
            Risk per trade (% of account)
            <input
              type="number"
              min={0.1}
              max={5}
              step={0.1}
              value={answers.riskPercent}
              onChange={(event) => setAnswers((current) => ({ ...current, riskPercent: Math.min(5, Math.max(0.1, Number(event.target.value) || 1)) }))}
              className="mt-1 h-8 w-full rounded border border-zinc-700 bg-zinc-950/80 px-2 font-mono text-xs text-zinc-100"
            />
          </label>
          <label className="text-[11px] text-zinc-400">
            Stop for the day after this many losses
            <input
              type="number"
              min={1}
              max={10}
              step={1}
              value={answers.maxDailyLosses ?? ""}
              placeholder="no limit"
              onChange={(event) => setAnswers((current) => ({ ...current, maxDailyLosses: event.target.value ? Math.max(1, Math.round(Number(event.target.value))) : null }))}
              className="mt-1 h-8 w-full rounded border border-zinc-700 bg-zinc-950/80 px-2 font-mono text-xs text-zinc-100"
            />
          </label>
          <label className="flex items-center gap-2 self-end pb-1.5 text-[11px] text-zinc-300">
            <input
              type="checkbox"
              checked={answers.flatForWeekend}
              onChange={(event) => setAnswers((current) => ({ ...current, flatForWeekend: event.target.checked }))}
              className="h-3.5 w-3.5 accent-brand-300"
            />
            Close everything before the weekend
          </label>
        </div>
      )}

      <div className="mt-4 flex justify-between">
        <Button variant="ghost" size="sm" disabled={stepIndex === 0} onClick={() => setStepIndex((index) => index - 1)}>Back</Button>
        {last ? (
          <Button size="sm" onClick={() => onBuilt(buildGuidedStrategy(answers))}>Build my strategy</Button>
        ) : (
          <Button size="sm" onClick={() => setStepIndex((index) => index + 1)}>Next</Button>
        )}
      </div>
    </div>
  );
}
