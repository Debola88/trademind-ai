"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { STRATEGY_PRESETS, type StrategyPreset } from "@trademind/shared/strategy-dsl/presets";
import { PAIRS, validateStrategy } from "@trademind/shared/strategy-dsl/schema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { newStrategy } from "@/lib/builder/definition";
import { startStrategyTest } from "@/lib/tester/client";
import type { TestOutcome, TestProgress } from "@/lib/tester/run-test";
import { formatR } from "@/lib/tester/format";
import { StrategyBuilder, isBuildable } from "../builder/strategy-builder";
import { ReportView } from "../tester/report-view";
import { PanelTitle, cx } from "./shared";

function presetResultLine(preset: StrategyPreset) {
  const result = preset.historicalResult;
  if (!result.tested) return "Not tested yet.";
  return `Tested: ${formatR(result.avgR)} per trade over ${result.outOfSampleTrades} trades; go-live gate ${result.passedGate ? "passed" : "not passed"}.`;
}

function progressLabel(progress: TestProgress | null) {
  if (!progress) return "Starting…";
  if (progress.stage === "reporting") return "Building the report…";
  const verb = progress.stage === "loading" ? "Loading candles for" : "Testing";
  return `${verb} ${progress.pair} (${progress.done + 1} of ${progress.total})…`;
}

const toJson = (preset: StrategyPreset) => JSON.stringify(preset.definition, null, 2);

export function TesterPage() {
  const [presetId, setPresetId] = useState<string | null>(STRATEGY_PRESETS[0].id);
  const [definition, setDefinition] = useState<unknown>(STRATEGY_PRESETS[0].definition);
  const [definitionText, setDefinitionText] = useState(() => toJson(STRATEGY_PRESETS[0]));
  const [syntaxError, setSyntaxError] = useState<string | null>(null);
  const [tab, setTab] = useState<"builder" | "json">("builder");
  const [pairs, setPairs] = useState<string[]>(["EUR/USD"]);
  const [testDays, setTestDays] = useState("60");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<TestProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<TestOutcome | null>(null);
  // The exact rules the shown report was produced with, and every version run
  // this session, to flag stale results and repeated re-testing.
  const [reportRules, setReportRules] = useState<string | null>(null);
  const [testedVersions, setTestedVersions] = useState<string[]>([]);
  const handle = useRef<{ cancel: () => void } | null>(null);

  // Stop any running test if the page is closed.
  useEffect(() => () => handle.current?.cancel(), []);

  const validation = useMemo(() => validateStrategy(definition), [definition]);
  const currentRules = useMemo(() => JSON.stringify(definition), [definition]);
  const days = Number(testDays);
  const daysValid = Number.isInteger(days) && days >= 7 && days <= 365;
  const canRun =
    !running && syntaxError === null && validation.valid && pairs.length > 0 && daysValid;

  function applyDefinition(next: unknown) {
    setDefinition(next);
    setDefinitionText(JSON.stringify(next, null, 2));
    setSyntaxError(null);
    setError(null);
  }

  function editJson(text: string) {
    setDefinitionText(text);
    try {
      setDefinition(JSON.parse(text) as unknown);
      setSyntaxError(null);
    } catch (cause) {
      setSyntaxError(cause instanceof Error ? cause.message : "Invalid JSON.");
    }
  }

  function choosePreset(preset: StrategyPreset) {
    setPresetId(preset.id);
    applyDefinition(structuredClone(preset.definition));
    setOutcome(null);
  }

  function startBlank() {
    setPresetId(null);
    applyDefinition(newStrategy());
    setOutcome(null);
  }

  function togglePair(pair: string) {
    setPairs((current) =>
      current.includes(pair) ? current.filter((item) => item !== pair) : [...current, pair],
    );
  }

  function run() {
    if (!canRun) return;
    setRunning(true);
    setError(null);
    setOutcome(null);
    setProgress(null);
    setReportRules(currentRules);
    setTestedVersions((current) => (current.includes(currentRules) ? current : [...current, currentRules]));
    handle.current = startStrategyTest(
      { definition, pairs, testDays: days },
      {
        onProgress: setProgress,
        onResult: (result) => {
          setOutcome(result);
          setRunning(false);
        },
        onError: (message) => {
          setError(message);
          setRunning(false);
        },
      },
    );
  }

  function cancel() {
    handle.current?.cancel();
    setRunning(false);
    setProgress(null);
  }

  return (
    <div className="dashboard-stack">
      <section className="panel">
        <PanelTitle
          title="Strategy Tester"
          subtitle="Test a strategy on history it was not shaped around, with spread, slippage and commission included. Past results, not a prediction."
        />
        <div className="grid gap-3 md:grid-cols-3">
          {STRATEGY_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => choosePreset(preset)}
              aria-pressed={preset.id === presetId}
              className={cx(
                "rounded-md border p-3 text-left text-xs transition-colors",
                preset.id === presetId
                  ? "border-cyan-400 bg-cyan-400/10"
                  : "border-slate-700 hover:border-slate-500",
              )}
            >
              <strong className="block text-sm text-slate-100">{preset.name}</strong>
              <span className="mt-1 block text-slate-400">{preset.summary}</span>
              <span
                className={cx(
                  "mt-2 block font-medium",
                  preset.historicalResult.tested ? "red" : "text-slate-500",
                )}
              >
                {presetResultLine(preset)}
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="panel">
        <PanelTitle
          title="Your strategy"
          subtitle="Build it with the form, or edit the JSON directly. Both show the same strategy."
          action={
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={startBlank}>
                Start blank
              </Button>
              <Button size="sm" variant={tab === "builder" ? "default" : "outline"} onClick={() => setTab("builder")} aria-pressed={tab === "builder"}>
                Builder
              </Button>
              <Button size="sm" variant={tab === "json" ? "default" : "outline"} onClick={() => setTab("json")} aria-pressed={tab === "json"}>
                JSON
              </Button>
            </div>
          }
        />
        {validation.valid && syntaxError === null ? (
          <p className="micro-disclaimer green">The strategy is valid.</p>
        ) : (
          <ul role="alert" className="list-disc space-y-1 pl-5 text-xs text-rose-300">
            {syntaxError && <li>That is not valid JSON: {syntaxError}</li>}
            {!syntaxError &&
              !validation.valid &&
              validation.errors.slice(0, 6).map((item) => (
                <li key={`${item.path}-${item.message}`}>
                  {item.path ? <code>{item.path}</code> : "strategy"}: {item.message}
                </li>
              ))}
            {!syntaxError && !validation.valid && validation.errors.length > 6 && (
              <li>…and {validation.errors.length - 6} more.</li>
            )}
          </ul>
        )}
      </section>

      {tab === "builder" ? (
        isBuildable(definition) ? (
          <StrategyBuilder definition={definition} onChange={applyDefinition} />
        ) : (
          <section className="panel">
            <p className="micro-disclaimer red">
              This definition is missing parts the builder needs (name, entry chart, indicators, rules, stop or
              target). Fix it in the JSON tab, or press Start blank.
            </p>
          </section>
        )
      ) : (
        <section className="panel">
          <PanelTitle title="Strategy definition (JSON)" subtitle="Errors appear as you type." />
          <Textarea
            aria-label="Strategy definition in JSON"
            value={definitionText}
            onChange={(event) => editJson(event.target.value)}
            spellCheck={false}
            className="min-h-96 font-mono text-xs"
          />
        </section>
      )}

      <section className="panel">
        <PanelTitle title="Run" subtitle="Each run uses unseen 60-day windows by default; nothing is tuned." />
        <div className="flex flex-wrap items-end gap-6">
          <fieldset className="flex flex-wrap gap-4 text-xs text-slate-200">
            <legend className="mb-1 text-slate-400">Pairs</legend>
            {PAIRS.map((pair) => (
              <label key={pair} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={pairs.includes(pair)}
                  onChange={() => togglePair(pair)}
                  disabled={running}
                />
                {pair}
              </label>
            ))}
          </fieldset>
          <label className="text-xs text-slate-400">
            Test window (days)
            <Input
              value={testDays}
              onChange={(event) => setTestDays(event.target.value)}
              inputMode="numeric"
              disabled={running}
              className="mt-1 w-28"
              aria-invalid={!daysValid}
            />
          </label>
          {!running ? (
            <Button onClick={run} disabled={!canRun}>
              Run test
            </Button>
          ) : (
            <Button variant="outline" onClick={cancel}>
              Cancel
            </Button>
          )}
        </div>
        {!daysValid && <p className="micro-disclaimer red">Use a whole number of days from 7 to 365.</p>}
        {running && (
          <p role="status" className="micro-disclaimer">
            <LoaderCircle className="mr-1 inline h-3.5 w-3.5 animate-spin align-[-2px]" aria-hidden="true" />
            {progressLabel(progress)}
          </p>
        )}
        {error && (
          <p role="alert" className="micro-disclaimer red">
            {error}
          </p>
        )}
      </section>

      {outcome && reportRules !== null && reportRules !== currentRules && (
        <p role="status" className="micro-disclaimer red">
          This report is for the previous version of your rules. Run the test again to see the effect of your changes.
        </p>
      )}
      {testedVersions.length >= 3 && (
        <p role="note" className="micro-disclaimer">
          You have tested {testedVersions.length} versions of your rules on the same history. Each change tried on the
          same data makes a good result less trustworthy, because a version can pass by luck. Prefer a few
          well-reasoned rules over many tweaks.
        </p>
      )}
      {outcome && <ReportView report={outcome.report} results={outcome.results} />}
    </div>
  );
}
