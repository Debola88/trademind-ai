"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Grid3x3, Lock } from "lucide-react";
import { gridValues, MIN_CELL_TRADES, stabilitySettings, stabilityVerdict, type StabilityCell, type StabilitySetting } from "@trademind/shared/backtest/stability";
import { testerApi } from "@/lib/tester/api";
import { startStabilityMap } from "@/lib/tester/client";
import { Button } from "../ui/button";
import { PanelTitle, cx } from "../pages/shared";
import type { RobustnessSource } from "./robustness-check";

const VERDICT_STYLE = {
  plateau: "border-emerald-400/30 bg-emerald-950/15 text-emerald-200",
  mixed: "border-amber-400/30 bg-amber-950/15 text-amber-200",
  spike: "border-rose-400/30 bg-rose-950/15 text-rose-200",
  none: "border-rose-400/30 bg-rose-950/15 text-rose-200",
  unknown: "border-zinc-700 text-zinc-300",
} as const;

const shown = (value: number) => (Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(4))));

/** A cell's colour: green for gains, red for losses, stronger with size. Few-trade cells are faded. */
function cellTone(cell: StabilityCell) {
  if (cell.invalid) return "bg-zinc-900/60 text-zinc-600";
  if (cell.avgR === null || cell.trades < MIN_CELL_TRADES) return "bg-zinc-900/60 text-zinc-500";
  const strength = Math.min(1, Math.abs(cell.avgR) / 0.2);
  if (cell.avgR > 0) return strength > 0.66 ? "bg-emerald-500/40 text-emerald-50" : strength > 0.33 ? "bg-emerald-500/25 text-emerald-100" : "bg-emerald-500/12 text-emerald-200";
  return strength > 0.66 ? "bg-rose-500/40 text-rose-50" : strength > 0.33 ? "bg-rose-500/25 text-rose-100" : "bg-rose-500/12 text-rose-200";
}

/** Default axes: a rule's threshold across and an indicator length down, when there are both. */
function defaultAxes(settings: StabilitySetting[]) {
  const threshold = settings.find((setting) => setting.path.startsWith("entry."));
  const first = threshold ?? settings[0];
  const length = settings.find((setting) => setting.path !== first?.path && setting.whole);
  const second = length ?? settings.find((setting) => setting.path !== first?.path);
  return { a: first?.path ?? "", b: second?.path ?? "" };
}

/**
 * "Is this edge real or lucky?" The strategy re-tested at five values of two
 * of its own settings (25 tests), shown as a heat map with a plain verdict.
 * Uses a hidden run, so it never counts as a test. Pro only.
 */
export function StabilityMap({ source, allowed }: { source: RobustnessSource | null; allowed: boolean }) {
  const settings = useMemo(() => (source ? stabilitySettings(source.definition) : []), [source]);
  const [pathA, setPathA] = useState(() => defaultAxes(settings).a);
  const [pathB, setPathB] = useState(() => defaultAxes(settings).b);
  const [state, setState] = useState<"idle" | "running" | "done">("idle");
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [cells, setCells] = useState<StabilityCell[] | null>(null);
  const [error, setError] = useState("");
  const handle = useRef<{ cancel: () => void } | null>(null);
  const openRun = useRef<string | null>(null);

  const close = (message: string) => {
    const runId = openRun.current;
    openRun.current = null;
    if (runId) void testerApi.completeRun(runId, { error: message }).catch(() => undefined);
  };

  // A new test result starts over, stopping a map still running for the old one.
  useEffect(() => {
    handle.current?.cancel();
    handle.current = null;
    close("Stability map stopped.");
    setState("idle");
    setCells(null);
    setError("");
    const axes = defaultAxes(settings);
    setPathA(axes.a);
    setPathB(axes.b);
  }, [source, settings]);
  useEffect(() => () => {
    handle.current?.cancel();
    close("Stability map stopped.");
  }, []);

  const settingA = settings.find((setting) => setting.path === pathA) ?? null;
  const settingB = settings.find((setting) => setting.path === pathB) ?? null;
  const valuesA = useMemo(() => (settingA ? gridValues(settingA) : []), [settingA]);
  const valuesB = useMemo(() => (settingB ? gridValues(settingB) : []), [settingB]);
  const verdict = useMemo(() => (cells && settingA && settingB ? stabilityVerdict(cells, { a: settingA.value, b: settingB.value }) : null), [cells, settingA, settingB]);

  async function run() {
    if (!source || !settingA || !settingB) return;
    setState("running");
    setError("");
    setCells(null);
    setProgress({ done: 0, total: valuesA.length * valuesB.length });
    let started: { runId: string };
    try {
      started = await testerApi.startGridRun({ definition: source.definition, pairs: source.pairs, testDays: source.testDays, strategyId: source.strategyId });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The map could not start.");
      setState("idle");
      return;
    }
    openRun.current = started.runId;
    handle.current = startStabilityMap(
      { definition: source.definition, pairs: source.pairs, testDays: source.testDays, a: { path: settingA.path, values: valuesA }, b: { path: settingB.path, values: valuesB } },
      {
        onProgress: (done, total) => setProgress({ done, total }),
        onResult: (result) => {
          close("Stability map (not a test result).");
          setCells(result);
          setState("done");
        },
        onError: (message) => {
          close("Stability map failed.");
          setError(message);
          setState("idle");
        },
      },
      { runId: started.runId },
    );
  }

  function cancel() {
    handle.current?.cancel();
    handle.current = null;
    close("Stability map cancelled.");
    setState("idle");
  }

  const subtitle = "Is this edge real or lucky? The strategy re-tested at five values of two of its settings.";
  if (!allowed) {
    return (
      <section className="panel">
        <PanelTitle title="Stability map" subtitle={subtitle} />
        <div className="flex flex-col items-start gap-3 rounded-lg border border-brand-300/30 bg-brand-300/5 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-start gap-2 text-[12px] leading-5 text-zinc-200">
            <Lock className="mt-0.5 size-3.5 shrink-0 text-brand-300" aria-hidden />
            See whether nearby settings also make money (a real edge) or only yours do (a lucky fit), as a colour map with a plain verdict. Part of Pro.
          </p>
          <Link href="/billing" className="shrink-0 rounded-md bg-brand-300 px-3 py-2 text-[12px] font-semibold text-zinc-950 hover:bg-brand-200">Upgrade to Pro</Link>
        </div>
      </section>
    );
  }
  if (!source) return null;
  if (settings.length < 2) {
    return (
      <section className="panel">
        <PanelTitle title="Stability map" subtitle={subtitle} />
        <p className="text-[12px] text-zinc-400">This strategy has fewer than two numbers to vary, so there is nothing to map.</p>
      </section>
    );
  }

  const select = (value: string, onChange: (value: string) => void, other: string, label: string) => (
    <label className="block min-w-0 text-[11px] text-zinc-400">
      {label}
      <select
        value={value}
        disabled={state === "running"}
        onChange={(event) => {
          onChange(event.target.value);
          setCells(null);
          setState("idle");
        }}
        className="mt-1 h-9 w-full min-w-0 rounded-md border border-zinc-700 bg-zinc-950/80 px-2 text-xs text-zinc-100"
      >
        {settings.map((setting: StabilitySetting) => (
          <option key={setting.path} value={setting.path} disabled={setting.path === other}>
            {setting.label} (now {shown(setting.value)})
          </option>
        ))}
      </select>
    </label>
  );

  const byKey = new Map((cells ?? []).map((cell) => [`${cell.a}|${cell.b}`, cell]));
  const percent = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <section className="panel">
      <PanelTitle title="Stability map" subtitle={subtitle} />
      <div className="grid gap-3 sm:grid-cols-2">
        {select(pathA, setPathA, pathB, "Across")}
        {select(pathB, setPathB, pathA, "Down")}
      </div>
      <p className="mt-2 text-[11px] leading-5 text-zinc-500">
        Tries {settingA ? valuesA.map(shown).join(", ") : "–"} across and {settingB ? valuesB.map(shown).join(", ") : "–"} down:{" "}
        {valuesA.length * valuesB.length} tests on {source.pairs.join(", ")}. Does not use a test from your allowance.
      </p>

      {state === "running" ? (
        <div className="mt-3" aria-busy="true">
          <div className="flex items-center justify-between gap-2 text-[12px] text-zinc-300">
            <span>Testing {progress.done} of {progress.total}…</span>
            <Button size="sm" variant="ghost" onClick={cancel}>Cancel</Button>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-800">
            <div className="h-full rounded-full bg-brand-300 transition-[width]" style={{ width: `${Math.max(4, percent)}%` }} />
          </div>
        </div>
      ) : (
        <div className="mt-3">
          <Button size="sm" onClick={() => void run()} disabled={!settingA || !settingB || pathA === pathB}>
            <Grid3x3 size={14} aria-hidden="true" /> {cells ? "Map again" : "Draw the map"}
          </Button>
        </div>
      )}
      {error && <p className="mt-2 text-[12px] text-rose-300" role="alert">{error}</p>}

      {cells && settingA && settingB && (
        <>
          {verdict && (
            <div className={cx("mt-4 rounded-lg border p-3", VERDICT_STYLE[verdict.verdict])}>
              <p className="text-[13px] font-semibold">
                {verdict.title}
                {verdict.positivePct !== null && <span className="ml-2 font-normal text-zinc-300">{verdict.positivePct.toFixed(0)}% of tested settings made money</span>}
              </p>
              <p className="mt-1 text-[12px] leading-5 text-zinc-300">{verdict.note}</p>
            </div>
          )}
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[460px] border-separate border-spacing-1 text-center font-mono text-[11px] tabular-nums" aria-label="Average R per trade for each pair of settings">
              <thead>
                <tr>
                  <th className="px-1 text-left font-sans text-[10px] font-medium text-zinc-500">
                    <span className="block">Down: {settingB.label}</span>
                    <span className="block">Across: {settingA.label}</span>
                  </th>
                  {valuesA.map((value) => (
                    <th key={value} className={cx("px-1 font-sans text-[11px] font-medium", value === settingA.value ? "text-brand-300" : "text-zinc-400")}>{shown(value)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {valuesB.map((valueB) => (
                  <tr key={valueB}>
                    <th className={cx("px-1 text-left font-sans text-[11px] font-medium", valueB === settingB.value ? "text-brand-300" : "text-zinc-400")}>{shown(valueB)}</th>
                    {valuesA.map((valueA) => {
                      const cell = byKey.get(`${valueA}|${valueB}`);
                      const mine = valueA === settingA.value && valueB === settingB.value;
                      return (
                        <td
                          key={valueA}
                          className={cx("rounded px-1 py-2", cell ? cellTone(cell) : "bg-zinc-900/60", mine && "ring-2 ring-brand-300")}
                          title={cell ? (cell.invalid ? "Not a valid combination" : `${cell.trades} trades${cell.winRatePct === null ? "" : `, ${cell.winRatePct.toFixed(0)}% won`}`) : undefined}
                        >
                          {!cell || cell.invalid ? "n/a" : cell.avgR === null ? "0 trades" : `${cell.avgR >= 0 ? "+" : "−"}${Math.abs(cell.avgR).toFixed(2)}R`}
                          {cell && !cell.invalid && cell.avgR !== null && <span className="block text-[9px] opacity-70">{cell.trades} tr</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[10px] leading-4 text-zinc-500">
            Average R per trade after costs. The outlined cell is your strategy. Faded cells had fewer than {MIN_CELL_TRADES} trades and are not counted in the verdict.
          </p>
        </>
      )}
    </section>
  );
}
