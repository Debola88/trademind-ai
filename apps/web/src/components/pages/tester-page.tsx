"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { STRATEGY_PRESETS, type StrategyPreset } from "@trademind/shared/strategy-dsl/presets";
import { PAIRS, validateStrategy } from "@trademind/shared/strategy-dsl/schema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { startStrategyTest } from "@/lib/tester/client";
import type { TestOutcome, TestProgress } from "@/lib/tester/run-test";
import { formatR } from "@/lib/tester/format";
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
  const [presetId, setPresetId] = useState(STRATEGY_PRESETS[0].id);
  const [definitionText, setDefinitionText] = useState(() => toJson(STRATEGY_PRESETS[0]));
  const [pairs, setPairs] = useState<string[]>(["EUR/USD"]);
  const [testDays, setTestDays] = useState("60");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<TestProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<TestOutcome | null>(null);
  const handle = useRef<{ cancel: () => void } | null>(null);

  // Stop any running test if the page is closed.
  useEffect(() => () => handle.current?.cancel(), []);

  const parsed = useMemo(() => {
    try {
      return { value: JSON.parse(definitionText) as unknown, syntaxError: null };
    } catch (cause) {
      return { value: null, syntaxError: cause instanceof Error ? cause.message : "Invalid JSON." };
    }
  }, [definitionText]);
  const validation = useMemo(
    () => (parsed.syntaxError ? null : validateStrategy(parsed.value)),
    [parsed],
  );
  const days = Number(testDays);
  const daysValid = Number.isInteger(days) && days >= 7 && days <= 365;
  const canRun =
    !running && validation?.valid === true && pairs.length > 0 && daysValid;

  function choosePreset(preset: StrategyPreset) {
    setPresetId(preset.id);
    setDefinitionText(toJson(preset));
    setOutcome(null);
    setError(null);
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
    handle.current = startStrategyTest(
      { definition: parsed.value, pairs, testDays: days },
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
          title="Strategy definition"
          subtitle="Edit the rules directly. Errors appear as you type."
        />
        <Textarea
          aria-label="Strategy definition in JSON"
          value={definitionText}
          onChange={(event) => setDefinitionText(event.target.value)}
          spellCheck={false}
          className="min-h-72 font-mono text-xs"
        />
        {parsed.syntaxError && (
          <p role="alert" className="micro-disclaimer red">
            That is not valid JSON: {parsed.syntaxError}
          </p>
        )}
        {validation && !validation.valid && (
          <ul role="alert" className="mt-2 list-disc space-y-1 pl-5 text-xs text-rose-300">
            {validation.errors.slice(0, 6).map((item) => (
              <li key={`${item.path}-${item.message}`}>
                {item.path ? <code>{item.path}</code> : "strategy"}: {item.message}
              </li>
            ))}
            {validation.errors.length > 6 && <li>…and {validation.errors.length - 6} more.</li>}
          </ul>
        )}
        {validation?.valid && (
          <p className="micro-disclaimer green">The definition is valid.</p>
        )}
      </section>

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

      {outcome && <ReportView report={outcome.report} results={outcome.results} />}
    </div>
  );
}
