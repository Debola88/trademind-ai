"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { LoaderCircle } from "lucide-react";
import { PRO_PRESET_LISTING, STRATEGY_PRESETS, type PresetMarket, type ProPresetListing, type StrategyPreset } from "@trademind/shared/strategy-dsl/presets";
import { validateStrategy } from "@trademind/shared/strategy-dsl/schema";
import { cannotTrade, lintStrategy } from "@trademind/shared/strategy-dsl/lint";
import { RuleCheck } from "../tester/rule-check";
import { StabilityMap } from "../tester/stability-map";
import { isCfd } from "@trademind/shared/instruments/registry";
import { cfdAccessReady, useMarkets } from "@/lib/client/use-markets";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { describeStrategy, newStrategy } from "@/lib/builder/definition";
import {
  testerApi,
  type RunSummary,
  type SavedStrategy,
  type StoredReport,
  type StoredRun,
  type Usage,
} from "@/lib/tester/api";
import { startStrategyTest } from "@/lib/tester/client";
import { cumulativeR, downsampleCurve, formatR } from "@/lib/tester/format";
import type { ReportPdfDetails } from "@/lib/tester/export-report";
import type { TestOutcome, TestProgress } from "@/lib/tester/run-test";
import { StrategyBuilder, isBuildable } from "../builder/strategy-builder";
import { ReportView } from "../tester/report-view";
import { decodeTradeLog } from "@trademind/shared/prop/simulate";
import { ExportStrategy } from "../tester/export-strategy";
import { LuckCheck } from "../tester/luck-check";
import { ShareReportButton } from "../tester/share-report-button";
import { SharedReportsList } from "../tester/shared-reports-list";
import { ReportDownload } from "../tester/report-download";
import { RunHistory } from "../tester/run-history";
import { SavedStrategies } from "../tester/saved-strategies";
import { InstrumentPicker } from "../markets/instrument-picker";
import { CfdAccess } from "../markets/cfd-access";
import { PanelTitle, cx } from "./shared";
import { useErrorToast } from "@/lib/client/use-error-toast";
import { useOwnCosts } from "@/lib/client/use-own-costs";

/** Every preset card: the free ones with their rules, the Pro ones without (fetched on choosing). */
const PRESET_CARDS: Array<StrategyPreset | ProPresetListing> = [...STRATEGY_PRESETS, ...PRO_PRESET_LISTING];

function presetResultLine(preset: StrategyPreset | ProPresetListing) {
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
const messageOf = (cause: unknown) => (cause instanceof Error ? cause.message : "Something went wrong.");

function usageLine(usage: Usage | null) {
  if (!usage) return null;
  if (usage.limit === null) return `${usage.used} tests run this month (${usage.planLabel} plan, no limit).`;
  const left = Math.max(usage.limit - usage.used, 0);
  return `${usage.used} of ${usage.limit} tests used this month, ${left} left (${usage.planLabel} plan).`;
}

function reportPdfDetails(
  definition: unknown,
  pairs: string[],
  testDays: number | null,
  createdAt: string,
): ReportPdfDetails {
  if (!isBuildable(definition)) {
    return {
      strategyName: "Strategy test",
      entryTimeframe: "Not available",
      pairs,
      testDays,
      createdAt,
      strategyRules: [],
    };
  }
  return {
    strategyName: definition.meta.name,
    entryTimeframe: definition.entryTimeframe,
    pairs,
    testDays,
    createdAt,
    strategyRules: describeStrategy(definition),
  };
}

type TesterStep = "choose" | "edit" | "test" | "results";

const STEPS: Array<{ id: TesterStep; label: string }> = [
  { id: "choose", label: "Choose" },
  { id: "edit", label: "Edit" },
  { id: "test", label: "Test" },
  { id: "results", label: "Results" },
];

/** The four steps of the tester, always visible, so a long page never hides where you are. */
function StepBar({ step, onStep, hasResults, running }: { step: TesterStep; onStep: (next: TesterStep) => void; hasResults: boolean; running: boolean }) {
  return (
    <nav aria-label="Tester steps" className="sticky top-0 z-20 -mx-1 flex gap-1 rounded-lg border border-zinc-800 bg-zinc-950/95 p-1 backdrop-blur">
      {STEPS.map((item, index) => (
        <button
          key={item.id}
          type="button"
          onClick={() => onStep(item.id)}
          aria-current={step === item.id ? "step" : undefined}
          className={cx(
            "flex-1 rounded-md px-2 py-2 text-xs font-medium transition-colors",
            step === item.id ? "bg-brand-400/15 text-brand-200" : "text-zinc-400 hover:text-zinc-200",
          )}
        >
          <span className="mr-1 font-mono text-[10px] text-zinc-500">{index + 1}</span>
          {item.label}
          {item.id === "test" && running ? " …" : ""}
          {item.id === "results" && hasResults && step !== "results" ? " ●" : ""}
        </button>
      ))}
    </nav>
  );
}

function StepButtons({ back, next }: { back?: { label: string; onClick: () => void }; next?: { label: string; onClick: () => void } }) {
  return (
    <div className="flex items-center justify-between gap-2">
      {back ? <Button variant="outline" size="sm" onClick={back.onClick}>{back.label}</Button> : <span />}
      {next ? <Button size="sm" onClick={next.onClick}>{next.label}</Button> : null}
    </div>
  );
}

export function TesterPage() {
  const [presetId, setPresetId] = useState<string | null>(STRATEGY_PRESETS[0].id);
  // Pro presets load from the server; the newest choice wins, and its error shows under the presets.
  const presetTicket = useRef(0);
  const [presetError, setPresetError] = useState<string | null>(null);
  useErrorToast(presetError);
  // A loaded Pro preset's favoured markets (Pro only: they come with its rules from the server).
  const [presetMarkets, setPresetMarkets] = useState<{ name: string; markets: PresetMarket[]; avoid: string | null } | null>(null);
  const [definition, setDefinition] = useState<unknown>(STRATEGY_PRESETS[0].definition);
  const [definitionText, setDefinitionText] = useState(() => toJson(STRATEGY_PRESETS[0]));
  const [syntaxError, setSyntaxError] = useState<string | null>(null);
  const [tab, setTab] = useState<"builder" | "json">("builder");
  // The page is long, so it is shown one step at a time: choose a starting point, edit the rules, run the test, read the results.
  const [step, setStep] = useState<TesterStep>("choose");
  const [pairs, setPairs] = useState<string[]>(["EUR/USD"]);
  // Slippage the user's own broker fills showed; offered when the chosen markets have enough fills.
  const ownCosts = useOwnCosts();
  const [useOwnCostsOn, setUseOwnCostsOn] = useState(false);
  const ownForPairs = ownCosts.filter((market) => pairs.includes(market.symbol));
  const [testDays, setTestDays] = useState("60");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<TestProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<TestOutcome | null>(null);
  // The exact rules the shown report was produced with, and every version run
  // this session, to flag stale results and repeated re-testing.
  const [reportRules, setReportRules] = useState<string | null>(null);
  const [testedVersions, setTestedVersions] = useState<string[]>([]);
  const [outcomeDetails, setOutcomeDetails] = useState<{
    definition: unknown;
    pairs: string[];
    testDays: number;
    createdAt: string;
    /** The saved strategy that was tested, if any (the selection can change afterwards). */
    strategyId: string | null;
    /** Markets whose slippage came from the user's own fills. */
    ownCosts: string[];
    /** The stored run, which a verified public link is made from. */
    runId: string;
  } | null>(null);
  // A stable object for the stability map, which starts over whenever its source changes.
  const stabilitySource = useMemo(
    () => (outcomeDetails ? { definition: outcomeDetails.definition, pairs: outcomeDetails.pairs, testDays: outcomeDetails.testDays, strategyId: outcomeDetails.strategyId } : null),
    [outcomeDetails],
  );
  const handle = useRef<{ cancel: () => void } | null>(null);
  // The registered test that is currently running, so it can be closed out.
  const activeRun = useRef<string | null>(null);

  const [strategies, setStrategies] = useState<SavedStrategy[] | null>(null);
  const [strategyLimit, setStrategyLimit] = useState<number | null>(null);
  const [currentStrategyId, setCurrentStrategyId] = useState<string | null>(null);
  const [strategyBusy, setStrategyBusy] = useState(false);
  const [strategyError, setStrategyError] = useState<string | null>(null);
  const [startingForward, setStartingForward] = useState(false);

  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  /** A Pro-only preset a Free account tried to load. */
  const [lockedPreset, setLockedPreset] = useState<string | null>(null);
  // Pro (and the trial) gets every prop firm, custom rules and the risk finder.
  const propAccess = usage?.planId === "pro" ? "full" : "basic";
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<StoredRun | null>(null);
  // The trade log of the past test whose rules were just loaded, for the export check.
  const [reusedLog, setReusedLog] = useState<{ rules: string; log: NonNullable<StoredRun["report"]>["tradeLog"] } | null>(null);

  const refreshHistory = useCallback(async () => {
    try {
      const result = await testerApi.listRuns();
      setRuns(result.runs);
      setUsage(result.usage);
      setHistoryError(null);
    } catch (cause) {
      setHistoryError(messageOf(cause));
      setRuns((current) => current ?? []);
    }
  }, []);

  useEffect(() => {
    void refreshHistory();
    testerApi
      .listStrategies()
      .then((result) => {
        setStrategies(result.strategies);
        setStrategyLimit(result.limit);
        // /tester?strategy=<id> (from My strategies) opens that strategy for editing.
        const wanted = new URLSearchParams(window.location.search).get("strategy");
        const match = wanted ? result.strategies.find((item) => item.id === wanted) : undefined;
        if (match) openStrategy(match);
      })
      .catch((cause) => {
        setStrategyError(messageOf(cause));
        setStrategies((current) => current ?? []);
      });
  }, [refreshHistory]);

  // Stop a running test, and close out its record, if the page is left.
  useEffect(
    () => () => {
      handle.current?.cancel();
      if (activeRun.current) {
        void testerApi.completeRun(activeRun.current, { error: "The page was closed." }).catch(() => undefined);
      }
    },
    [],
  );

  const validation = useMemo(() => validateStrategy(definition, { crossMarket: true }), [definition]);
  // Only a valid strategy is checked for rules that cannot work as written.
  const ruleCheck = useMemo(() => (validation.valid ? lintStrategy(definition) : null), [definition, validation.valid]);
  const neverTrades = ruleCheck !== null && cannotTrade(ruleCheck);
  const currentRules = useMemo(() => JSON.stringify(definition), [definition]);
  // Entry times of a test on the rules now on screen: the fresh result, or the past report being viewed.
  const testerEntries = useMemo(() => {
    const fresh = outcome && "report" in outcome && reportRules === currentRules ? outcome.report.tradeLog : null;
    const past = viewing?.report && JSON.stringify(viewing.definition) === currentRules ? viewing.report.tradeLog : null;
    const reused = reusedLog && reusedLog.rules === currentRules ? reusedLog.log : null;
    const trades = decodeTradeLog(fresh ?? past ?? reused);
    return trades.length > 0 ? trades.map((trade) => trade.entryMs) : null;
  }, [outcome, reportRules, currentRules, viewing, reusedLog]);
  const days = Number(testDays);
  const daysValid = Number.isInteger(days) && days >= 7 && days <= 365;
  const markets = useMarkets();
  const wantsCfds = pairs.some((pair) => isCfd(pair));
  const cfdBlocked = wantsCfds && (markets.status.name !== "ready" || !cfdAccessReady(markets.status.data));
  const canRun = !running && syntaxError === null && validation.valid && !neverTrades && pairs.length > 0 && daysValid && !cfdBlocked;
  const canSave = syntaxError === null && validation.valid;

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
      setSyntaxError(messageOf(cause));
    }
  }

  async function choosePreset(preset: StrategyPreset | ProPresetListing) {
    const ticket = ++presetTicket.current;
    setPresetError(null);
    // Locked here only when the plan is known to be Free; before it has loaded,
    // the server decides (it refuses a Free account with the same message).
    if (preset.plan === "pro" && usage && usage.planId !== "pro") {
      setPresetMarkets(null);
      setLockedPreset(preset.name);
      return;
    }
    let definition: unknown = "definition" in preset ? preset.definition : null;
    let favoured: typeof presetMarkets = null;
    if (!definition) {
      // A Pro preset's rules come from the server, which checks the plan again.
      try {
        const loaded = (await testerApi.getProPreset(preset.id)).preset;
        definition = loaded.definition;
        favoured = loaded.markets?.length ? { name: loaded.name, markets: loaded.markets, avoid: loaded.avoid ?? null } : null;
      } catch (cause) {
        // A Free account refused by the server gets the usual upgrade line; anything else, the server's words.
        if (ticket === presetTicket.current) {
          if (/part of the Pro plan/.test(messageOf(cause))) {
            setPresetMarkets(null);
            setLockedPreset(preset.name);
          } else setPresetError(messageOf(cause));
        }
        return;
      }
      // Another preset was chosen while this one loaded: that one wins.
      if (ticket !== presetTicket.current) return;
    }
    setPresetMarkets(favoured);
    setLockedPreset(null);
    setPresetId(preset.id);
    setCurrentStrategyId(null);
    applyDefinition(structuredClone(definition));
    setOutcome(null);
    setViewing(null);
  }

  function startBlank() {
    setPresetMarkets(null);
    setPresetId(null);
    setCurrentStrategyId(null);
    applyDefinition(newStrategy());
    setOutcome(null);
    setViewing(null);
  }

  async function closeRun(runId: string, result: { report: StoredReport } | { error: string }) {
    activeRun.current = null;
    try {
      await testerApi.completeRun(runId, result);
    } catch (cause) {
      setHistoryError(`The result could not be saved to your history: ${messageOf(cause)}`);
    }
    await refreshHistory();
  }

  async function run() {
    if (!canRun) return;
    setRunning(true);
    setError(null);
    setOutcome(null);
    setViewing(null);
    setProgress(null);

    // Register the test first: this is where the plan and monthly limit are
    // checked, and it returns the id the candle downloads must carry.
    let started: { runId: string };
    try {
      started = await testerApi.startRun({ definition, pairs, testDays: days, strategyId: currentStrategyId });
    } catch (cause) {
      setError(messageOf(cause));
      setRunning(false);
      return;
    }
    activeRun.current = started.runId;
    setReportRules(currentRules);
    setTestedVersions((current) => (current.includes(currentRules) ? current : [...current, currentRules]));
    setOutcomeDetails({
      definition: structuredClone(definition),
      pairs: [...pairs],
      testDays: days,
      createdAt: new Date().toISOString(),
      strategyId: currentStrategyId,
      ownCosts: useOwnCostsOn ? ownForPairs.map((market) => market.symbol) : [],
      runId: started.runId,
    });

    handle.current = startStrategyTest(
      { definition, pairs, testDays: days, slippageBySymbol: useOwnCostsOn && ownForPairs.length > 0 ? Object.fromEntries(ownForPairs.map((market) => [market.symbol, market.slippagePips])) : undefined },
      {
        onProgress: setProgress,
        onResult: (result) => {
          setOutcome(result);
          setRunning(false);
          setStep("results");
          const stored: StoredReport = {
            ...result.report,
            curve: downsampleCurve(cumulativeR(result.results)),
          };
          void closeRun(started.runId, { report: stored });
        },
        onError: (message) => {
          setError(message);
          setRunning(false);
          void closeRun(started.runId, { error: message });
        },
      },
      { runId: started.runId },
    );
  }

  function cancel() {
    handle.current?.cancel();
    setRunning(false);
    setProgress(null);
    if (activeRun.current) void closeRun(activeRun.current, { error: "Cancelled by the user." });
  }

  // ---- Saved strategies ----

  async function withStrategyBusy(action: () => Promise<void>) {
    setStrategyBusy(true);
    setStrategyError(null);
    try {
      await action();
    } catch (cause) {
      setStrategyError(messageOf(cause));
    } finally {
      setStrategyBusy(false);
    }
  }

  const saveAsNew = () =>
    withStrategyBusy(async () => {
      const { strategy } = await testerApi.saveStrategy(definition);
      setStrategies((current) => [strategy, ...(current ?? [])]);
      setCurrentStrategyId(strategy.id);
    });

  // A test run from unsaved rules has no strategy to forward test yet: save it first, then open the run dialog.
  async function saveThenForwardTest() {
    if (startingForward) return;
    setStartingForward(true);
    try {
      const { strategy } = await testerApi.saveStrategy(definition);
      setStrategies((current) => [strategy, ...(current ?? [])]);
      setCurrentStrategyId(strategy.id);
      window.location.assign(`/strategies?run=${strategy.id}`);
    } catch (cause) {
      toast.error(messageOf(cause));
      setStartingForward(false);
    }
  }

  const saveChanges = () =>
    withStrategyBusy(async () => {
      if (!currentStrategyId) return;
      const { strategy } = await testerApi.updateStrategy(currentStrategyId, definition);
      setStrategies((current) => [strategy, ...(current ?? []).filter((item) => item.id !== strategy.id)]);
    });

  function openStrategy(strategy: SavedStrategy) {
    if (strategy.locked || !strategy.definition) {
      setStrategyError(strategy.locked ?? "This strategy can't be opened.");
      return;
    }
    setPresetMarkets(null);
    setPresetId(null);
    setCurrentStrategyId(strategy.id);
    applyDefinition(structuredClone(strategy.definition));
    setOutcome(null);
    setViewing(null);
    setStrategyError(null);
    setStep("edit");
  }

  const removeStrategy = (strategy: SavedStrategy) =>
    withStrategyBusy(async () => {
      await testerApi.deleteStrategy(strategy.id);
      setStrategies((current) => (current ?? []).filter((item) => item.id !== strategy.id));
      if (strategy.id === currentStrategyId) setCurrentStrategyId(null);
    });

  // ---- Past tests ----

  async function viewRun(summary: RunSummary) {
    setHistoryBusy(true);
    setHistoryError(null);
    try {
      const { run: stored } = await testerApi.getRun(summary.id);
      if (!stored.report) throw new Error("This test has no stored report.");
      // A report missing its go-live results would crash the report view; say so instead.
      if (!stored.report.gate) throw new Error("This test's stored report is incomplete, so it cannot be shown. Use its rules to run the test again.");
      setOutcome(null);
      setViewing(stored);
      setStep("results");
    } catch (cause) {
      setHistoryError(messageOf(cause));
    } finally {
      setHistoryBusy(false);
    }
  }

  async function reuseRules(summary: RunSummary) {
    setHistoryBusy(true);
    setHistoryError(null);
    try {
      const { run: stored } = await testerApi.getRun(summary.id);
      if (stored.locked || !stored.definition) throw new Error(stored.locked ?? "This test's rules are not available.");
      setPresetMarkets(null);
      setPresetId(null);
      setCurrentStrategyId(null);
      applyDefinition(structuredClone(stored.definition));
      setOutcome(null);
      setViewing(null);
      setStep("edit");
      setReusedLog(stored.report?.tradeLog ? { rules: JSON.stringify(stored.definition), log: stored.report.tradeLog } : null);
    } catch (cause) {
      setHistoryError(messageOf(cause));
    } finally {
      setHistoryBusy(false);
    }
  }

  return (
    <div className="dashboard-stack">
      <StepBar step={step} onStep={setStep} hasResults={Boolean(outcome || viewing)} running={running} />
      <div className={step === "choose" ? "contents" : "hidden"}>
      <section className="panel">
        <PanelTitle
          title="Strategy Tester"
          subtitle="Test a strategy on history it was not shaped around, with spread, slippage and commission included. Past results, not a prediction."
        />
        <div className="grid gap-3 md:grid-cols-3">
          {PRESET_CARDS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => void choosePreset(preset)}
              aria-pressed={preset.id === presetId}
              className={cx(
                "rounded-md border p-3 text-left text-xs transition-colors",
                preset.id === presetId ? "border-brand-400 bg-brand-400/10" : "border-zinc-700 hover:border-zinc-500",
              )}
            >
              <strong className="flex flex-wrap items-center gap-2 text-sm text-zinc-100">
                {preset.name}
                {preset.plan === "pro" && (
                  <span className="rounded border border-brand-300/40 px-1 py-px font-mono text-[9px] font-semibold tracking-wider text-brand-300">PRO</span>
                )}
              </strong>
              <span className="mt-1 block text-zinc-400">{preset.summary}</span>
              <span
                className={cx("mt-2 block font-medium", !preset.historicalResult.tested ? "text-zinc-500" : preset.historicalResult.passedGate ? "green" : "red")}
              >
                {presetResultLine(preset)}
              </span>
            </button>
          ))}
        </div>
        {presetMarkets && (
          <div className="mt-3 rounded-md border border-brand-300/30 bg-brand-300/5 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[12px] font-semibold text-zinc-100">
                Favoured markets for {presetMarkets.name}{" "}
                <span className="rounded border border-brand-300/40 px-1 py-px font-mono text-[9px] font-semibold tracking-wider text-brand-300">PRO</span>
              </p>
              <Button
                size="sm"
                variant="outline"
                disabled={running}
                // A test takes up to four markets: the four best that made money.
                onClick={() => setPairs(presetMarkets.markets.filter((market) => market.avgR > 0).slice(0, 4).map((market) => market.symbol))}
              >
                Test the best 4
              </Button>
            </div>
            <ul className="mt-2 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {presetMarkets.markets.map((market) => (
                <li key={market.symbol} className="flex items-center justify-between gap-2 rounded border border-zinc-800 bg-zinc-950/40 px-2.5 py-1.5 text-[11px]">
                  <span className="font-mono text-zinc-100">{market.symbol}</span>
                  <span className={cx("font-mono tabular-nums", market.avgR > 0 ? "text-emerald-300" : "text-rose-300")}>
                    {formatR(market.avgR)} · {market.winRatePct.toFixed(0)}% wins · {market.trades} trades
                  </span>
                </li>
              ))}
            </ul>
            {presetMarkets.avoid && <p className="mt-2 text-[11px] leading-5 text-zinc-400">{presetMarkets.avoid}</p>}
          </div>
        )}
        {lockedPreset && (
          <p className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-brand-300/30 bg-brand-300/5 p-2.5 text-[12px] text-zinc-200" role="status">
            “{lockedPreset}” is part of the Pro plan.
            <Link href="/billing" className="font-semibold text-brand-300 hover:underline">Upgrade to Pro</Link>
          </p>
        )}
      </section>

      <SavedStrategies
        strategies={strategies}
        limit={strategyLimit}
        currentId={currentStrategyId}
        busy={strategyBusy}
        error={strategyError}
        canSave={canSave}
        onSave={() => void saveChanges()}
        onSaveAsNew={() => void saveAsNew()}
        onLoad={openStrategy}
        onDelete={(strategy) => void removeStrategy(strategy)}
      />
      <StepButtons next={{ label: "Next: edit the rules", onClick: () => setStep("edit") }} />
      </div>

      <div className={step === "edit" ? "contents" : "hidden"}>
      <section className="panel">
        <PanelTitle
          title="Your strategy"
          subtitle="Build it with the form, or edit the JSON directly. Both show the same strategy."
          action={
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={startBlank}>
                Start blank
              </Button>
              <ExportStrategy definition={definition} valid={validation.valid} testerEntries={testerEntries} />
              <Button
                size="sm"
                variant={tab === "builder" ? "default" : "outline"}
                onClick={() => setTab("builder")}
                aria-pressed={tab === "builder"}
              >
                Builder
              </Button>
              <Button
                size="sm"
                variant={tab === "json" ? "default" : "outline"}
                onClick={() => setTab("json")}
                aria-pressed={tab === "json"}
              >
                JSON
              </Button>
            </div>
          }
        />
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
          <PanelTitle title="Strategy definition (JSON)" subtitle="Errors appear under the Run test button as you type." />
          <Textarea
            aria-label="Strategy definition in JSON"
            value={definitionText}
            onChange={(event) => editJson(event.target.value)}
            spellCheck={false}
            className="min-h-96 font-mono text-xs"
          />
        </section>
      )}

      <StepButtons back={{ label: "Back", onClick: () => setStep("choose") }} next={{ label: "Next: run the test", onClick: () => setStep("test") }} />
      </div>

      <div className={step === "test" ? "contents" : "hidden"}>
      <section className="panel max-md:mb-16">
        <PanelTitle title="Run" subtitle="Each run uses unseen windows of the length below; nothing is tuned." />
        <div className="mb-4 grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          {markets.status.name === "ready" ? (
            <InstrumentPicker state={markets.status.data} value={pairs} onChange={setPairs} disabled={running} />
          ) : markets.status.name === "loading" ? (
            <div className="h-72 animate-pulse rounded-lg border border-zinc-800 bg-zinc-900/40" aria-label="Loading markets" />
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 p-3 text-xs text-rose-200">
              <p role="alert">{markets.status.message}</p>
              <Button size="sm" variant="secondary" onClick={() => void markets.reload()}>Retry</Button>
            </div>
          )}
          {wantsCfds && markets.status.name === "ready" && !cfdAccessReady(markets.status.data) && (
            <CfdAccess state={markets.status.data} update={markets.update} />
          )}
        </div>
        <div className="flex flex-wrap items-end gap-6">
          <label className="text-xs text-zinc-400">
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
          {ownForPairs.length > 0 && (
            <label className="flex max-w-md items-start gap-2 text-xs text-zinc-300">
              <input type="checkbox" checked={useOwnCostsOn} onChange={(event) => setUseOwnCostsOn(event.target.checked)} disabled={running} className="mt-0.5 accent-brand-300" />
              <span>
                Use my broker&apos;s real costs
                <span className="block text-[11px] leading-4 text-zinc-500">
                  {ownForPairs.map((market) => `${market.symbol}: ${market.measuredPips.toFixed(1)} pip per entry vs ${market.defaultSlippagePips} assumed (${market.fills} fills)`).join(" · ")}
                </span>
              </span>
            </label>
          )}
          {/* On a phone the button stays at the bottom of the screen: the page is many screens long. */}
          <div className="max-md:fixed max-md:inset-x-0 max-md:bottom-14 max-md:z-30 max-md:border-t max-md:border-zinc-800 max-md:bg-zinc-950/95 max-md:p-3 max-md:backdrop-blur max-md:[&>button]:h-11 max-md:[&>button]:w-full">
            {!running ? (
              <Button onClick={() => void run()} disabled={!canRun}>
                Run test
              </Button>
            ) : (
              <Button variant="outline" onClick={cancel}>
                Cancel
              </Button>
            )}
          </div>
        </div>
        {/* The strategy check sits right under the button, where it explains why a run is blocked. */}
        <div className="mt-3">
          {validation.valid && syntaxError === null ? (
            <>
              {!neverTrades && <p className="micro-disclaimer green">The strategy is valid.</p>}
              {ruleCheck && <RuleCheck result={ruleCheck} blocked={neverTrades} />}
            </>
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
        </div>
        {usage && <p className="micro-disclaimer">{usageLine(usage)}</p>}
        {!daysValid && <p className="micro-disclaimer red">Use a whole number of days from 7 to 365.</p>}
        {neverTrades && !running && <p className="micro-disclaimer red">These rules can never open a trade. Fix the problems listed above first.</p>}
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
      {!running && <StepButtons back={{ label: "Back to the rules", onClick: () => setStep("edit") }} />}
      </div>

      <div className={step === "results" ? "contents" : "hidden"}>
      {!outcome && !viewing && (
        <section className="panel">
          <p className="text-xs text-zinc-400">No report yet. Run a test, or open a past one below.</p>
        </section>
      )}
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
      {outcome && outcomeDetails && (
        <>
          {"notes" in outcome && outcome.notes && outcome.notes.length > 0 && (
            <p role="status" className="rounded-md border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-100">
              {outcome.notes.join(" ")}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {/* Testing leads into forward testing: the same saved rules, run on live prices in paper money. */}
            {currentStrategyId ? (
              <Link
                href={`/strategies?run=${currentStrategyId}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-brand-300 px-3.5 text-[12px] font-medium text-zinc-950 hover:bg-brand-200"
              >
                Forward test this strategy
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => void saveThenForwardTest()}
                disabled={startingForward}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-brand-300 px-3.5 text-[12px] font-medium text-zinc-950 hover:bg-brand-200 disabled:opacity-60"
              >
                {startingForward ? "Saving…" : "Save and forward test"}
              </button>
            )}
            {!running && <ShareReportButton runId={outcomeDetails.runId} />}
            <ReportDownload
              report={outcome.report}
              details={reportPdfDetails(
                outcomeDetails.definition,
                outcomeDetails.pairs,
                outcomeDetails.testDays,
                outcomeDetails.createdAt,
              )}
              curve={cumulativeR(outcome.results)}
            />
          </div>
          {outcomeDetails.ownCosts.length > 0 && (
            <p role="note" className="micro-disclaimer green">
              This test used your own broker&apos;s slippage for {outcomeDetails.ownCosts.join(", ")}, measured from your real fills, instead of the typical figure.
            </p>
          )}
          <ReportView
            report={outcome.report}
            results={outcome.results}
            propAccess={propAccess}
            findings={propAccess}
            robustness={{
              allowed: propAccess === "full",
              source: outcomeDetails ? { definition: outcomeDetails.definition, pairs: outcomeDetails.pairs, testDays: outcomeDetails.testDays, strategyId: outcomeDetails.strategyId } : null,
            }}
          />
          <LuckCheck pooled={outcome.report.pooled} strategyId={outcomeDetails.strategyId} />
          <StabilityMap allowed={propAccess === "full"} source={stabilitySource} />
        </>
      )}
      {viewing?.report && (
        <>
          <section className="panel">
            <PanelTitle
              title="Past report"
              subtitle={`Run on ${viewing.createdAt.slice(0, 10)} for ${viewing.pairs.join(", ")}. Use these rules to load the exact strategy it tested.`}
              action={
                <div className="flex gap-2">
                  <ReportDownload
                    report={viewing.report}
                    details={reportPdfDetails(
                      viewing.definition,
                      viewing.pairs,
                      viewing.settings?.testDays ?? null,
                      viewing.createdAt,
                    )}
                    curve={viewing.report.curve ?? []}
                  />
                  <Button size="sm" variant="outline" onClick={() => setViewing(null)}>
                    Close report
                  </Button>
                </div>
              }
            />
          </section>
          <ReportView
            report={viewing.report}
            curve={viewing.report.curve}
            propAccess={propAccess}
            findings={propAccess}
            robustness={{
              allowed: propAccess === "full",
              source: viewing.settings?.testDays ? { definition: viewing.definition, pairs: viewing.pairs, testDays: viewing.settings.testDays, strategyId: null } : null,
            }}
          />
        </>
      )}

      <SharedReportsList />
      <RunHistory
        runs={runs}
        viewingId={viewing?.id ?? null}
        busy={historyBusy}
        error={historyError}
        onView={(summary) => void viewRun(summary)}
        onReuseRules={(summary) => void reuseRules(summary)}
      />
      </div>
    </div>
  );
}
