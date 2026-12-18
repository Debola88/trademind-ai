"use client";

import { describeCoverage, testCoverage } from "@trademind/shared/tester/coverage";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { FlaskConical, MessageSquareText, Play, Plus, SlidersHorizontal } from "lucide-react";
import { STRATEGY_PRESETS } from "@trademind/shared/strategy-dsl/presets";
import { testerApi } from "@/lib/tester/api";
import { useFeatures } from "@/lib/client/use-features";
import { strategiesApi, type StrategiesOverview, type StrategyRow } from "@/lib/client/strategies-api";
import { ratio, relativeTime, signedMoney, signedR } from "@/lib/client/format";
import { Button } from "../ui/button";
import { ActionMenu } from "../ui/action-menu";
import { StatusPill } from "../ui/status-pill";
import { PanelTitle } from "../pages/shared";
import { ActivateDialog } from "./activate-dialog";
import { DeploymentPanel } from "./deployment-panel";
import { STATUS_LABEL } from "./status";
import { StackTable } from "../ui/stack-table";

const th = "px-3 py-2 text-left text-[10px] font-medium text-zinc-500";
const thNum = `${th} text-right`;
const td = "px-3 py-2.5 align-middle text-[11px] text-zinc-300";
const tdNum = `${td} text-right font-mono tabular-nums`;

function TestSummary({ row }: { row: StrategyRow }) {
  const test = row.latestTest;
  if (!test) return <span className="text-zinc-500">Not tested</span>;
  const byMarket = test.byMarket ?? [];
  const markets = byMarket.map((item) => item.market);
  // A pass is for the markets tested together. Warn about running markets the test did not cover or lost on.
  const coverage = testCoverage(byMarket, row.deployment?.instruments ?? []);
  const coverageNote = row.deployment && byMarket.length > 0 ? describeCoverage(coverage, { passed: test.gatePassed }).replace(/^The test covers every market it runs on\.$/, "") : "";
  return (
    <span className="flex flex-col items-end gap-0.5">
      <span className="font-mono tabular-nums text-zinc-200">
        {test.tradeCount ?? 0} trades · {signedR(test.avgR)} · PF {ratio(test.profitFactor)}
      </span>
      <span className="text-[10px] text-zinc-500">
        {test.gatePassed ? `Passed the go-live check${markets.length > 0 ? ` on ${markets.join(" + ")}` : ""}` : "Did not pass the go-live check"}
        {row.testOutdated ? " · older rules" : ""}
      </span>
      {coverageNote ? <span className="max-w-64 text-right text-[10px] text-amber-300">{coverageNote}</span> : null}
    </span>
  );
}

function LiveSummary({ row }: { row: StrategyRow }) {
  const performance = row.performance;
  if (!row.deployment) return <span className="text-zinc-600">–</span>;
  if (row.deployment.mode === "signals" && !performance) return <span className="text-zinc-500">Signals only</span>;
  if (!performance || performance.closedTrades === 0) {
    return <span className="text-zinc-500">{performance?.openTrades ? `${performance.openTrades} open` : "No closed trades yet"}</span>;
  }
  return (
    <span className="flex flex-col items-end gap-0.5">
      <span className="font-mono tabular-nums text-zinc-200">
        {performance.closedTrades} trades · {signedR(performance.avgR)}
      </span>
      <span className={`font-mono text-[10px] tabular-nums ${performance.netPnlUsd >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
        {signedMoney(performance.netPnlUsd)}
      </span>
    </span>
  );
}

/**
 * My strategies: every saved strategy, whether it is running and how, its
 * last test, and live results side by side.
 */
export function StrategiesPage() {
  const features = useFeatures();
  const [overview, setOverview] = useState<StrategiesOverview | null>(null);
  const [error, setError] = useState("");
  const [activating, setActivating] = useState<StrategyRow | null>(null);
  const [openDeployment, setOpenDeployment] = useState<string | null>(null);
  const [activateMode, setActivateMode] = useState<"signals" | "paper">("signals");
  // Links from elsewhere: ?open=<deployment id> (Positions) opens a running
  // strategy's panel; ?run=<strategy id> (the tester's "Forward test this
  // strategy") opens the run dialog with forward testing chosen.
  const [runRequest] = useState(() => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("run")));
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("open");
    if (id && /^[0-9a-f-]{36}$/i.test(id)) setOpenDeployment(id);
  }, []);
  useEffect(() => {
    const row = runRequest ? overview?.strategies.find((item) => item.id === runRequest) : null;
    if (!row) return;
    setActivateMode("paper");
    setActivating(row);
    window.history.replaceState(null, "", "/strategies");
  }, [runRequest, overview]);
  const [copying, setCopying] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setOverview(await strategiesApi.overview());
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your strategies could not be loaded.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function copyPreset(presetId: string) {
    const preset = STRATEGY_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    setCopying(presetId);
    setError("");
    try {
      await testerApi.saveStrategy(structuredClone(preset.definition));
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The strategy could not be copied.");
    } finally {
      setCopying(null);
    }
  }

  const official = STRATEGY_PRESETS.filter((preset) => preset.official);
  const limits = overview?.limits;

  return (
    <div className="dashboard-stack">
      <section className="panel">
        <PanelTitle
          title="My strategies"
          subtitle={
            !limits
              ? "Your saved strategies and what is running"
              : limits.activeDeployments >= 1000
                ? `${limits.running} running`
                : `${limits.running} of ${limits.activeDeployments} running on your plan`
          }
          action={
            <Link href="/strategies/new" className="primary-button">
              <Plus size={13} aria-hidden="true" /> New strategy
            </Link>
          }
        />

        {error && (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-md border border-rose-400/20 bg-rose-400/[0.05] px-3 py-2 text-[11px] text-rose-200" role="alert">
            {error}
            <Button variant="ghost" size="sm" onClick={() => void load()}>Retry</Button>
          </div>
        )}

        {!overview && !error && (
          <div className="mt-3 space-y-2" aria-label="Loading">
            {[0, 1, 2].map((key) => <div key={key} className="h-12 animate-pulse rounded bg-zinc-900/60" />)}
          </div>
        )}

        {overview && overview.strategies.length === 0 && (
          <div className="mt-4 rounded-lg border border-dashed border-zinc-800 px-4 py-8 text-center">
            <p className="text-[12px] text-zinc-200">You have no saved strategies yet.</p>
            <p className="mx-auto mt-1 max-w-md text-[11px] leading-5 text-zinc-500">
              Press <strong className="font-medium text-zinc-300">New strategy</strong> to describe how you trade in words, answer six questions, or build it rule by rule.
              Or copy an official strategy below and make it yours.
            </p>
          </div>
        )}

        {overview && overview.strategies.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <StackTable className="stack-title w-full min-w-180">
              <thead className="border-b border-zinc-800">
                <tr>
                  <th className={th}>Strategy</th>
                  <th className={th}>Status</th>
                  <th className={th}>Markets</th>
                  <th className={thNum}>Last test</th>
                  <th className={thNum}>Live</th>
                  <th className={`${th} sticky right-0 bg-[#0b0c0f] text-right`}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-900">
                {overview.strategies.map((row) => {
                  const status = STATUS_LABEL[row.status];
                  return (
                    <tr key={row.id} className="hover:bg-zinc-900/40">
                      <td className={td}>
                        <span className="block font-medium text-zinc-100">{row.name}</span>
                        <span className="text-[10px] text-zinc-500">
                          {row.entryTimeframe ?? "–"} · edited {relativeTime(row.updatedAt)}
                        </span>
                      </td>
                      <td className={td}>
                        <span className="flex flex-col items-start gap-1">
                          {row.locked ? (
                            <StatusPill tone="warning"><span title={row.locked}>Locked</span></StatusPill>
                          ) : (
                            <StatusPill tone={status.tone}><span title={status.hint}>{status.label}</span></StatusPill>
                          )}
                          {row.deployment?.hasUnpublishedChanges && <span className="text-[10px] text-sky-300">Unpublished edits</span>}
                        </span>
                      </td>
                      <td className={`${td} font-mono`}>{row.deployment ? row.deployment.instruments.join(", ") : <span className="font-sans text-zinc-600">–</span>}</td>
                      <td className={tdNum}><TestSummary row={row} /></td>
                      <td className={tdNum}><LiveSummary row={row} /></td>
                      {/* Pinned to the right edge, so the menu stays in reach when the table scrolls sideways on a phone. */}
                      <td className={`${td} sticky right-0 bg-[#0b0c0f] text-right shadow-[-12px_0_12px_-12px_rgba(0,0,0,0.9)] xl:shadow-none`}>
                        {row.locked ? (
                          <a href="/billing" className="text-[11px] font-medium text-brand-300 hover:underline" title={row.locked}>Unlock with Pro</a>
                        ) : (
                        <ActionMenu
                          label="Actions"
                          groups={[
                            [
                              row.deployment
                                ? { label: "Manage", description: "Mode, markets, pause or stop it", icon: SlidersHorizontal, onSelect: () => setOpenDeployment(row.deployment!.id) }
                                : { label: "Run", description: "Forward test it, or take its signals", icon: Play, onSelect: () => setActivating(row) },
                            ],
                            [
                              { label: "Edit & test", description: "Change its rules, test on history", icon: FlaskConical, href: `/tester?strategy=${row.id}` },
                              ...(features?.nlStrategy
                                ? [{ label: "Change in words", description: "Describe changes in plain English", icon: MessageSquareText, href: `/strategies/new?edit=${row.id}` }]
                                : []),
                            ],
                          ]}
                        />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </StackTable>
          </div>
        )}

        {overview && overview.orphanedDeployments.length > 0 && (
          <div className="mt-4 border-t border-zinc-800 pt-3">
            <p className="text-[11px] text-zinc-400">Still running, though the saved strategy was deleted:</p>
            <ul className="mt-2 space-y-1">
              {overview.orphanedDeployments.map(({ deployment }) => (
                <li key={deployment.id} className="flex items-center justify-between text-[11px] text-zinc-300">
                  <span>{deployment.name} · <span className="font-mono">{deployment.instruments.join(", ")}</span></span>
                  <Button size="sm" variant="ghost" onClick={() => setOpenDeployment(deployment.id)}>Manage</Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="panel">
        <PanelTitle title="Official strategies" subtitle="Start from the platform's own rules, then make them yours. Copies are fully editable." />
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {official.map((preset) => (
            <article key={preset.id} className="flex flex-col rounded-lg border border-zinc-800 p-3">
              <h3 className="text-[12px] font-medium text-zinc-100">{preset.name}</h3>
              <p className="mt-1 flex-1 text-[11px] leading-5 text-zinc-400">{preset.summary}</p>
              <div className="mt-3 flex items-center justify-between">
                <span className="text-[10px] text-zinc-500">{preset.definition.entryTimeframe} entries · not yet tested on your markets</span>
                <Button size="sm" variant="secondary" disabled={copying === preset.id} onClick={() => void copyPreset(preset.id)}>
                  {copying === preset.id ? "Copying…" : "Copy to my strategies"}
                </Button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {activating && (
        <ActivateDialog
          strategy={activating}
          initialMode={activateMode}
          onClose={() => {
            setActivating(null);
            setActivateMode("signals");
          }}
          onActivated={() => {
            setActivating(null);
            setActivateMode("signals");
            void load();
          }}
        />
      )}
      {openDeployment && <DeploymentPanel deploymentId={openDeployment} onClose={() => setOpenDeployment(null)} onChanged={() => void load()} />}
    </div>
  );
}
