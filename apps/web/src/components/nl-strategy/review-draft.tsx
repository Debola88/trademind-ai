"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Check, CornerDownRight, MessageSquareText } from "lucide-react";
import { applyMergePatch, adjustableNumbers, setNumberAt } from "@trademind/shared/nl-strategy/patch";
import { validateStrategy, type StrategyDefinition } from "@trademind/shared/strategy-dsl/schema";
import { SERIES_TYPE_HELP, SERIES_TYPE_LABELS } from "@/lib/builder/definition";
import { Button, cn } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { RulesDiff, RulesList } from "../strategies/rules-diff";
import type { Translation } from "./types";

export type Draft = {
  definition: StrategyDefinition;
  source: "words" | "guided";
  translation?: Translation;
  /** The rules before the latest change in words, to show what it changed. */
  previous?: StrategyDefinition;
};

type Props = {
  draft: Draft;
  onChange: (definition: StrategyDefinition) => void;
  onRefine?: (instruction: string) => Promise<void>;
  refining: boolean;
  onSave: (definition: StrategyDefinition, then: "test" | "list") => Promise<void>;
  saving: boolean;
  onStartOver: () => void;
  /** True when the draft changes a saved strategy: saving updates it in place. */
  editing?: boolean;
};

function Section({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-zinc-800 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-medium text-zinc-300">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/**
 * "Here is what I understood": the rules as sentences, the numbers that
 * matter as editable fields, what was assumed, what needs an answer, and what
 * could not be turned into a rule. Every edit is re-validated immediately.
 */
export function ReviewDraft({ draft, onChange, onRefine, refining, onSave, saving, onStartOver, editing = false }: Props) {
  const { definition, translation } = draft;
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [numberError, setNumberError] = useState("");
  const [instruction, setInstruction] = useState("");
  const [name, setName] = useState(definition.meta.name);

  const numbers = useMemo(() => adjustableNumbers(definition), [definition]);
  const indicators = useMemo(() => {
    const types = new Set(Object.values(definition.series).map((series) => series.type));
    return [...types].filter((type) => type !== "price");
  }, [definition]);

  function replace(next: unknown, onInvalid?: (message: string) => void) {
    const checked = validateStrategy(next);
    if (!checked.valid) {
      onInvalid?.(checked.errors[0]?.message ?? "That change is not allowed.");
      return false;
    }
    onChange(checked.definition);
    return true;
  }

  function choose(questionIndex: number, choiceIndex: number) {
    const question = translation?.questions[questionIndex];
    if (!question) return;
    if (replace(applyMergePatch(definition, question.choices[choiceIndex].patch))) {
      setAnswers((current) => ({ ...current, [questionIndex]: choiceIndex }));
    }
  }

  const finalDefinition = (): StrategyDefinition => ({ ...definition, meta: { ...definition.meta, name: name.trim() || definition.meta.name } });

  return (
    <div className="space-y-3">
      {translation?.summary && (
        <p className="flex gap-2 text-[12px] leading-5 text-zinc-200">
          <MessageSquareText size={15} className="mt-0.5 shrink-0 text-brand-300" aria-hidden="true" />
          {translation.summary}
        </p>
      )}

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="space-y-3">
          <Section title="The rules, exactly as they will be tested">
            <label className="mb-3 block text-[10px] text-zinc-500">
              Name
              <Input value={name} onChange={(event) => setName(event.target.value.slice(0, 80))} className="mt-1 h-8 text-xs" />
            </label>
            <RulesList definition={definition} />
          </Section>

          {draft.previous && (
            <Section title="What your last request changed">
              <RulesDiff running={draft.previous} saved={definition} />
            </Section>
          )}

          {numbers.length > 0 && (
            <Section title="Numbers you can adjust" aside={numberError && <span className="text-[10px] text-rose-300" role="alert">{numberError}</span>}>
              <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
                {numbers.map((item) => (
                  <label key={`${item.path.join(".")}=${item.value}`} className="flex items-center justify-between gap-3 text-[11px] text-zinc-400">
                    <span className="min-w-0 truncate" title={item.label}>{item.label}</span>
                    <input
                      type="number"
                      defaultValue={item.value}
                      step={item.integer ? 1 : "any"}
                      onBlur={(event) => {
                        const value = Number(event.target.value);
                        if (!Number.isFinite(value) || value === item.value) return;
                        setNumberError("");
                        const ok = replace(setNumberAt(definition, item.path, item.integer ? Math.round(value) : value), (message) =>
                          setNumberError(`${item.label}: ${message}`),
                        );
                        if (!ok) event.target.value = String(item.value);
                      }}
                      className="h-7 w-20 rounded border border-zinc-700 bg-zinc-950/80 px-2 text-right font-mono text-[11px] text-zinc-100 tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                    />
                  </label>
                ))}
              </div>
            </Section>
          )}
        </div>

        <div className="space-y-3">
          {translation && translation.questions.length > 0 && (
            <Section title="Please confirm">
              <div className="space-y-3">
                {translation.questions.map((question, questionIndex) => (
                  <div key={question.question}>
                    <p className="text-[11px] text-zinc-200">{question.question}</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {question.choices.map((choice, choiceIndex) => {
                        const selected = (answers[questionIndex] ?? 0) === choiceIndex;
                        return (
                          <button
                            key={choice.label}
                            type="button"
                            onClick={() => choose(questionIndex, choiceIndex)}
                            aria-pressed={selected}
                            className={cn(
                              "inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] transition-colors",
                              selected ? "border-brand-300/60 bg-brand-300/10 text-brand-100" : "border-zinc-700 text-zinc-300 hover:border-zinc-500",
                            )}
                          >
                            {selected && <Check size={11} aria-hidden="true" />}
                            {choice.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </Section>
          )}

          {translation && translation.assumptions.length > 0 && (
            <Section title="How your words were read">
              <ul className="space-y-2 text-[11px] leading-5">
                {translation.assumptions.map((item) => (
                  <li key={`${item.phrase}-${item.path}`}>
                    <span className="text-zinc-300">“{item.phrase}”</span>
                    <span className="mt-0.5 flex gap-1.5 text-zinc-400">
                      <CornerDownRight size={12} className="mt-1 shrink-0 text-zinc-600" aria-hidden="true" />
                      {item.interpretedAs}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {translation && translation.unsupported.length > 0 && (
            <section className="rounded-lg border border-amber-500/25 bg-amber-950/20 p-3">
              <h3 className="flex items-center gap-1.5 text-[11px] font-medium text-amber-100">
                <AlertTriangle size={13} className="text-amber-300" aria-hidden="true" /> Not included, because it cannot be tested
              </h3>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-5 text-amber-100/80">
                {translation.unsupported.map((item) => <li key={item}>{item}</li>)}
              </ul>
              <p className="mt-2 text-[10px] text-amber-200/70">The rules above trade without these. Keep them in mind when you review signals.</p>
            </section>
          )}

          {indicators.length > 0 && (
            <Section title="Indicators used">
              <dl className="space-y-1.5 text-[11px] leading-5">
                {indicators.map((type) => (
                  <div key={type}>
                    <dt className="text-zinc-300">{SERIES_TYPE_LABELS[type]}</dt>
                    <dd className="text-zinc-500">{SERIES_TYPE_HELP[type]}</dd>
                  </div>
                ))}
              </dl>
            </Section>
          )}

          {onRefine && (
            <Section title="Change something in words">
              <Textarea
                value={instruction}
                onChange={(event) => setInstruction(event.target.value.slice(0, 1000))}
                placeholder="For example: only trade the London session, and make the stop 2 ATR."
                className="min-h-16 text-xs"
                disabled={refining}
              />
              <Button
                size="sm"
                variant="secondary"
                className="mt-2"
                disabled={refining || instruction.trim().length < 5}
                onClick={() => void onRefine(instruction.trim()).then(() => setInstruction(""), () => {})}
              >
                {refining ? "Updating…" : "Apply change"}
              </Button>
            </Section>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-3">
        <Button variant="ghost" size="sm" onClick={onStartOver} disabled={saving}>{editing ? "Discard changes" : "Start over"}</Button>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" disabled={saving} onClick={() => void onSave(finalDefinition(), "list")}>{editing ? "Save changes" : "Save to my strategies"}</Button>
          <Button size="sm" disabled={saving} onClick={() => void onSave(finalDefinition(), "test")}>
            {saving ? "Saving…" : "Save and test"}
          </Button>
        </div>
      </div>
    </div>
  );
}
