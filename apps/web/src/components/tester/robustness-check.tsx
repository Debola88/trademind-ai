"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Lock, ShieldQuestion, X } from "lucide-react";
import type { StrategyReport } from "@trademind/shared/backtest/report";
import { COST_STRESS, robustnessVerdict, type RobustnessResult } from "@trademind/shared/backtest/robustness";
import { decodeTradeLog } from "@trademind/shared/prop/simulate";
import { testerApi } from "@/lib/tester/api";
import { startStrategyTest } from "@/lib/tester/client";
import type { TestProgress } from "@/lib/tester/run-test";
import { Button } from "../ui/button";
import { PanelTitle, cx } from "../pages/shared";

/** What the report was produced from, so the cost check can re-run exactly that test. */
export type RobustnessSource = { definition: unknown; pairs: string[]; testDays: number; strategyId: string | null };

const VERDICT = {
  robust: { title: "Holds up", tone: "text-emerald-300", border: "border-emerald-400/30 bg-emerald-950/15", note: "It passed every stress test. That is good evidence of a real edge, not proof: forward test it before real money." },
  fragile: { title: "Fragile", tone: "text-amber-300", border: "border-amber-400/30 bg-amber-950/15", note: "One stress test broke it. Forward test it on paper and keep the risk small." },
  overfit: { title: "Likely overfit", tone: "text-rose-300", border: "border-rose-400/30 bg-rose-950/15", note: "It looks fitted to this history rather than a real edge. Simplify the rules instead of tuning them further." },
  unknown: { title: "Not enough to judge", tone: "text-zinc-300", border: "border-zinc-700", note: "There were too few trades to run the checks." },
} as const;

/**
 * "Is it overfit?" under a test report. Most checks use the report's own
 * trades; the cost check re-runs the test with costs 50% higher (a hidden run
 * that never counts as a test result). Pro only.
 */
export function RobustnessCheck({ report, source, allowed }: { report: StrategyReport; source: RobustnessSource | null; allowed: boolean }) {
  const trades = useMemo(() => decodeTradeLog(report.tradeLog), [report.tradeLog]);
  const [state, setState] = useState<"idle" | "running" | "done">("idle");
  const [progress, setProgress] = useState<TestProgress | null>(null);
  const [result, setResult] = useState<RobustnessResult | null>(null);
  const [error, setError] = useState("");
  const handle = useRef<{ cancel: () => void } | null>(null);
  const openRun = useRef<string | null>(null);

  // A new report clears the old verdict and stops a check still running for the old one.
  useEffect(() => {
    handle.current?.cancel();
    handle.current = null;
    if (openRun.current) {
      void testerApi.completeRun(openRun.current, { error: "Overfit check stopped." }).catch(() => undefined);
      openRun.current = null;
    }
    setState("idle");
    setResult(null);
    setError("");
  }, [report]);
  useEffect(
    () => () => {
      handle.current?.cancel();
      if (openRun.current) void testerApi.completeRun(openRun.current, { error: "Overfit check stopped." }).catch(() => undefined);
    },
    [],
  );

  async function run() {
    if (!source) return;
    setState("running");
    setError("");
    setProgress(null);
    let started: { runId: string; versionsTried: number };
    try {
      started = await testerApi.startCheckRun(source);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The check could not start.");
      setState("idle");
      return;
    }
    openRun.current = started.runId;
    // The re-run is only a stress test, never a result of record: close it as "failed".
    const close = () => {
      openRun.current = null;
      return testerApi.completeRun(started.runId, { error: "Overfit check re-run (costs raised); not a test result." }).catch(() => undefined);
    };
    handle.current = startStrategyTest(
      { definition: source.definition, pairs: source.pairs, testDays: source.testDays, costMultiplier: COST_STRESS },
      {
        onProgress: setProgress,
        onResult: (outcome) => {
          void close();
          setResult(robustnessVerdict({ trades, sensitivity: report.sensitivity, versionsTried: started.versionsTried, stressedAvgR: outcome.report.tradeCount > 0 ? outcome.report.pooled.avgR : null }));
          setState("done");
        },
        onError: (message) => {
          void close();
          setError(message);
          setState("idle");
        },
      },
      { runId: started.runId },
    );
  }

  const intro = "Stress tests that show whether this result is a real edge or fitted to the past.";
  let body: React.ReactNode;
  if (!allowed) {
    body = (
      <div className="mt-3 flex flex-col items-start gap-3 rounded-lg border border-brand-300/30 bg-brand-300/5 p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-start gap-2 text-[12px] leading-5 text-zinc-200">
          <Lock className="mt-0.5 size-3.5 shrink-0 text-brand-300" aria-hidden />
          Before you trust a good result, check it: higher costs, without the best trades, both halves of history, nearby settings, and how many
          versions you tried. You get a plain verdict: Holds up, Fragile or Likely overfit. Part of Pro.
        </p>
        <Link href="/billing" className="shrink-0 rounded-md bg-brand-300 px-3 py-2 text-[12px] font-semibold text-zinc-950 hover:bg-brand-200">Upgrade to Pro</Link>
      </div>
    );
  } else if (!report.gate.passed) {
    body = <p className="micro-disclaimer mt-2">This result did not pass the go-live gate, so there is no edge to stress-test yet.</p>;
  } else if (trades.length === 0 || !source) {
    body = <p className="micro-disclaimer mt-2">Run this test again to check it: this report was saved before the overfit check existed.</p>;
  } else if (state === "idle") {
    body = (
      <div className="mt-3 flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[12px] leading-5 text-zinc-400">
          Re-runs the test with costs 50% higher and checks the result up to five ways. Takes about as long as the test, and does not use a test.
        </p>
        <Button size="sm" onClick={() => void run()}>Check this result</Button>
      </div>
    );
  } else if (state === "running") {
    const done = progress ? Math.round(((progress.done + (progress.stage === "reporting" ? 1 : 0.5)) / Math.max(1, progress.total)) * 100) : 5;
    body = (
      <div className="mt-3" aria-busy="true">
        <p className="text-[12px] text-zinc-300">
          Re-running with higher costs{progress?.pair ? ` · ${progress.pair}` : ""}…
        </p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-800">
          <div className="h-full rounded-full bg-brand-300 transition-all" style={{ width: `${Math.min(100, done)}%` }} />
        </div>
      </div>
    );
  } else if (result) {
    const look = VERDICT[result.verdict];
    body = (
      <div className={cx("mt-3 rounded-lg border p-3", look.border)}>
        <p className={cx("text-[18px] font-semibold", look.tone)}>{look.title}</p>
        {result.reason && <p className="mt-1 text-[12px] leading-5 text-zinc-200">{result.reason}</p>}
        <p className="mt-1 text-[11px] leading-5 text-zinc-400">{look.note}</p>
        <ul className="mt-3 space-y-2">
          {result.checks.map((check) => (
            <li key={check.id} className="flex items-start gap-2 text-[12px] leading-5">
              {check.passed ? <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-400" aria-label="Passed" /> : <X className="mt-0.5 size-3.5 shrink-0 text-rose-400" aria-label="Failed" />}
              <span>
                <span className="text-zinc-200">{check.label}.</span> <span className="text-zinc-400">{check.detail}</span>
              </span>
            </li>
          ))}
        </ul>
        <button type="button" className="mt-3 text-[11px] text-brand-300 hover:underline" onClick={() => void run()}>Run the check again</button>
      </div>
    );
  }

  return (
    <section className="panel" aria-label="Is it overfit?">
      <PanelTitle title="Is it overfit?" subtitle={intro} action={<ShieldQuestion className="size-4 text-zinc-500" aria-hidden />} />
      {error && <p className="mt-2 text-[12px] text-rose-300" role="alert">{error}</p>}
      {body}
    </section>
  );
}
