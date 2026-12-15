"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { ForwardTestReportCard } from "./forward-test-report";
import { PropProgress } from "./prop-progress";
import { TrackRecordCard } from "./track-record-card";
import * as Tabs from "@radix-ui/react-tabs";
import Link from "next/link";
import { GitCompareArrows, Pause, Play, SlidersHorizontal, Square } from "lucide-react";
import { getInstrument } from "@trademind/shared/instruments/registry";
import { strategiesApi, type DeploymentChange, type DeploymentDetail } from "@/lib/client/strategies-api";
import { dateTime, price, relativeTime, signedMoney, signedR } from "@/lib/client/format";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { StatusPill } from "../ui/status-pill";
import { EVENT_LABEL } from "./status";
import { RulesDiff, RulesList } from "./rules-diff";
import { TradeChart } from "../charts/trade-chart";
import { TradeExplanation } from "./trade-explanation";
import { LimitsFields, type BrokerLimits } from "./limits-fields";
import { ChangeAccount } from "./change-account";
import { storedTimeframe } from "@/lib/charts/trade-window";
import { useErrorToast } from "@/lib/client/use-error-toast";

/** Limit edits and account moves are stored as a mode change carrying what changed. */
const modeDetail = (event: { kind: string; detail: unknown }, key: "limits" | "connection") =>
  event.kind === "mode_changed" && typeof event.detail === "object" && event.detail !== null && key in event.detail;
const eventLabel = (event: { kind: string; detail: unknown }) =>
  modeDetail(event, "limits") ? "Limits changed" : modeDetail(event, "connection") ? "Broker account changed" : (EVENT_LABEL[event.kind] ?? event.kind);

const decimalsFor = (symbol: string) => getInstrument(symbol)?.priceDecimals ?? 5;

const tabClass =
  "border-b-2 border-transparent px-1 pb-2 text-[11px] text-zinc-400 transition-colors hover:text-zinc-200 data-[state=active]:border-brand-300 data-[state=active]:text-zinc-100";

function Stat({ label, value, tone }: { label: string; value: string; tone?: "positive" | "negative" }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] text-zinc-500">{label}</p>
      <p className={`mt-0.5 font-mono text-[13px] tabular-nums ${tone === "positive" ? "text-emerald-300" : tone === "negative" ? "text-rose-300" : "text-zinc-100"}`}>
        {value}
      </p>
    </div>
  );
}

function EmptyRow({ columns, text }: { columns: number; text: string }) {
  return (
    <tr>
      <td colSpan={columns} className="px-2 py-8 text-center text-[11px] text-zinc-500">{text}</td>
    </tr>
  );
}

const th = "px-2 py-1.5 text-left text-[10px] font-medium text-zinc-500";
const thNum = `${th} text-right`;
const td = "px-2 py-1.5 text-[11px] text-zinc-300";
const tdNum = `${td} text-right font-mono tabular-nums`;

/** One running strategy: results, the exact rules running, signals, trades and history. */
export function DeploymentPanel({ deploymentId, onClose, onChanged }: { deploymentId: string; onClose: () => void; onChanged: () => void }) {
  const [detail, setDetail] = useState<DeploymentDetail | null>(null);
  const [error, setError] = useState("");
  useErrorToast(error);
  const [busy, setBusy] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const [chartFor, setChartFor] = useState<string | null>(null);
  /** The limits being edited, or null when not editing. */
  const [editLimits, setEditLimits] = useState<BrokerLimits | null>(null);
  const [movingAccount, setMovingAccount] = useState(false);

  const load = useCallback(async () => {
    try {
      setDetail(await strategiesApi.detail(deploymentId));
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load this strategy.");
    }
  }, [deploymentId]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Saves a change; true when it went through. */
  async function change(next: DeploymentChange) {
    setBusy(true);
    setError("");
    try {
      await strategiesApi.change(deploymentId, next);
      await load();
      onChanged();
      if (next.action === "set_limits") setEditLimits(null);
      if (next.action === "stop") onClose();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The change could not be saved.");
      return false;
    } finally {
      setBusy(false);
      setConfirmStop(false);
    }
  }

  const deployment = detail?.deployment;
  const performance = detail?.performance;
  const winRate = performance && performance.closedTrades > 0 ? `${Math.round((performance.wins / performance.closedTrades) * 100)}%` : "–";

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-240">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2 pr-6">
            <DialogTitle className="text-sm font-semibold">{deployment?.name ?? "Running strategy"}</DialogTitle>
            {deployment && (
              <StatusPill tone={deployment.status === "active" ? "positive" : "warning"}>
                {deployment.status === "active" ? (deployment.mode === "paper" ? "Forward test (paper)" : deployment.mode === "broker" ? "Broker" : "Signals") : "Paused"}
              </StatusPill>
            )}
          </div>
          <DialogDescription className="text-[11px] text-zinc-400">
            {deployment
              ? `${deployment.instruments.join(", ")} · ${deployment.entryTimeframe} · last checked ${relativeTime(deployment.lastRunAt)}`
              : "Loading…"}
          </DialogDescription>
        </DialogHeader>

        {!detail && !error && <div className="mt-4 h-48 animate-pulse rounded-lg bg-zinc-900/60" aria-label="Loading" />}

        {detail && deployment && (
          <>
            <div className="mt-4 grid grid-cols-2 gap-4 rounded-lg border border-zinc-800 p-3 sm:grid-cols-5">
              <Stat label="Closed trades" value={String(performance?.closedTrades ?? 0)} />
              <Stat label="Open" value={String(performance?.openTrades ?? 0)} />
              <Stat label="Win rate" value={winRate} />
              <Stat label="Average" value={signedR(performance?.avgR)} tone={(performance?.avgR ?? 0) > 0 ? "positive" : (performance?.avgR ?? 0) < 0 ? "negative" : undefined} />
              <Stat label="Net P&L" value={signedMoney(performance?.netPnlUsd ?? 0)} tone={(performance?.netPnlUsd ?? 0) > 0 ? "positive" : (performance?.netPnlUsd ?? 0) < 0 ? "negative" : undefined} />
            </div>

            {deployment.mode !== "signals" && detail.forwardTest && <ForwardTestReportCard report={detail.forwardTest} />}

            <TrackRecordCard deploymentId={deployment.id} />

            {deployment.mode === "broker" && deployment.limits && (
              <section className="mt-3 rounded-lg border border-zinc-800 p-3 text-[11px]" aria-label="Broker limits">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="text-zinc-300">
                    Trading a broker account · {deployment.limits.approval === "auto" ? "orders placed automatically" : "each order needs your approval"}
                  </p>
                  {!editLimits && !movingAccount && (
                    <Button variant="secondary" size="sm" disabled={busy} onClick={() => setEditLimits(deployment.limits)}>
                      <SlidersHorizontal size={13} aria-hidden="true" /> Edit limits
                    </Button>
                  )}
                </div>
                <ChangeAccount
                  currentId={deployment.brokerConnectionId}
                  paused={deployment.status === "paused"}
                  instruments={deployment.instruments}
                  limits={deployment.limits}
                  busy={busy}
                  hidden={Boolean(editLimits)}
                  onEditingChange={setMovingAccount}
                  onChange={change}
                />
                {editLimits ? (
                  <form
                    className="mt-3 space-y-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void change({ action: "set_limits", limits: editLimits });
                    }}
                  >
                    <LimitsFields value={editLimits} onChange={setEditLimits} disabled={busy} />
                    <p className="text-[10px] leading-4 text-zinc-500">
                      New limits apply to the next signal. Trades already open or waiting for approval keep the size they were given.
                    </p>
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setEditLimits(null)}>Cancel</Button>
                      <Button type="submit" size="sm" disabled={busy}>{busy ? "Saving…" : "Save limits"}</Button>
                    </div>
                  </form>
                ) : (
                  <>
                    <p className="mt-1 font-mono text-zinc-400 tabular-nums">
                      max risk {deployment.limits.maxRiskPercent}% · max daily loss {deployment.limits.maxDailyLossPercent}% · max {deployment.limits.maxOpenPositions} open · {deployment.limits.maxPerMarket} per market · leverage ≤ {deployment.limits.maxLeverage}:1
                    </p>
                    <Link href="/positions" className="mt-2 inline-block text-brand-300 hover:underline">Open positions</Link>
                  </>
                )}
              </section>
            )}

            <PropProgress
              mode={deployment.mode}
              setup={deployment.propChallenge}
              state={detail.challenge}
              access={detail.propChallenge}
              busy={busy}
              onChange={(next) => void change(next)}
            />

            {deployment.hasUnpublishedChanges && (
              <section className="mt-3 rounded-lg border border-sky-400/25 bg-sky-950/20 p-3" aria-label="Unpublished changes">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-2 text-[12px] font-medium text-sky-100">
                    <GitCompareArrows size={14} aria-hidden="true" /> Your saved rules have changed
                  </p>
                  <div className="flex gap-2">
                    {deployment.strategyId && (
                      <Link href={`/tester?strategy=${deployment.strategyId}`} className="secondary-button">Test changes</Link>
                    )}
                    <Button size="sm" disabled={busy} onClick={() => void change({ action: "publish" })}>Publish to this strategy</Button>
                  </div>
                </div>
                <p className="mt-1 text-[11px] text-zinc-400">The running version stays as it is until you publish. Trades already open finish under the rules they were opened with.</p>
                {!detail.rulesLocked && <div className="mt-3"><RulesDiff running={detail.runningRules} saved={detail.savedRules} /></div>}
              </section>
            )}

            <Tabs.Root defaultValue="overview" className="mt-4">
              <Tabs.List className="flex gap-4 border-b border-zinc-800" aria-label="Strategy details">
                <Tabs.Trigger value="overview" className={tabClass}>Rules</Tabs.Trigger>
                <Tabs.Trigger value="signals" className={tabClass}>Signals <span className="text-zinc-500">{detail.signals.length}</span></Tabs.Trigger>
                <Tabs.Trigger value="trades" className={tabClass}>Trades <span className="text-zinc-500">{detail.trades.length}</span></Tabs.Trigger>
                <Tabs.Trigger value="history" className={tabClass}>History</Tabs.Trigger>
              </Tabs.List>

              <Tabs.Content value="overview" className="pt-3 focus:outline-none">
                {detail.rulesLocked ? (
                  <p className="text-[12px] leading-5 text-zinc-300">
                    {detail.rulesLocked} <Link href="/billing" className="font-semibold text-brand-300 hover:underline">Upgrade to Pro</Link>
                  </p>
                ) : (
                  <>
                    <p className="mb-2 text-[10px] text-zinc-500">Running exactly these rules:</p>
                    <RulesList definition={detail.runningRules} />
                  </>
                )}
              </Tabs.Content>

              <Tabs.Content value="signals" className="max-h-80 overflow-auto pt-2 focus:outline-none">
                <ul className="space-y-2 sm:hidden">
                  {detail.signals.length === 0 && <li className="py-4 text-center text-[11px] text-zinc-500">No signals yet. They appear here when a candle closes with your entry conditions met.</li>}
                  {detail.signals.map((signal) => (
                    <li key={signal.id} className="rounded-lg border border-zinc-800 bg-zinc-950/40 p-3 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2">
                          <span className={signal.direction === "BUY" ? "text-emerald-300" : "text-rose-300"}>{signal.direction === "BUY" ? "▲ Buy" : "▼ Sell"}</span>
                          <span className="font-mono text-zinc-100">{signal.symbol}</span>
                        </span>
                        <span className="text-zinc-500">{dateTime(signal.signalTime)}</span>
                      </div>
                      <dl className="mt-2 grid grid-cols-3 gap-2 font-mono tabular-nums">
                        {([["Entry", signal.entryReference], ["Stop", signal.stopLoss], ["Target", signal.takeProfit]] as const).map(([label, value]) => (
                          <div key={label}>
                            <dt className="font-sans text-[10px] text-zinc-500">{label}</dt>
                            <dd className="text-zinc-200">{price(value, decimalsFor(signal.symbol))}</dd>
                          </div>
                        ))}
                      </dl>
                      <p className="mt-2 text-zinc-400">
                        {signal.status === "FILLED" ? "Paper trade opened" : signal.status === "SKIPPED" ? `Skipped · ${signal.statusReason ?? ""}` : "Shown"}
                      </p>
                    </li>
                  ))}
                </ul>
                <table className="hidden w-full min-w-[560px] sm:table">
                  <thead className="sticky top-0 bg-zinc-950">
                    <tr><th className={th}>Candle</th><th className={th}>Market</th><th className={th}>Side</th><th className={thNum}>Entry</th><th className={thNum}>Stop</th><th className={thNum}>Target</th><th className={th}>Outcome</th></tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-900">
                    {detail.signals.length === 0 && <EmptyRow columns={7} text="No signals yet. They appear here when a candle closes with your entry conditions met." />}
                    {detail.signals.map((signal) => (
                      <tr key={signal.id}>
                        <td className={td}>{dateTime(signal.signalTime)}</td>
                        <td className={`${td} font-mono`}>{signal.symbol}</td>
                        <td className={td}>{signal.direction === "BUY" ? "▲ Buy" : "▼ Sell"}</td>
                        <td className={tdNum}>{price(signal.entryReference, decimalsFor(signal.symbol))}</td>
                        <td className={tdNum}>{price(signal.stopLoss, decimalsFor(signal.symbol))}</td>
                        <td className={tdNum}>{price(signal.takeProfit, decimalsFor(signal.symbol))}</td>
                        <td className={td} title={signal.statusReason ?? undefined}>
                          {signal.status === "FILLED" ? "Paper trade opened" : signal.status === "SKIPPED" ? <span className="text-zinc-400">Skipped · {signal.statusReason}</span> : "Shown"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Tabs.Content>

              <Tabs.Content value="trades" className="max-h-80 overflow-auto pt-2 focus:outline-none">
                <ul className="space-y-2 sm:hidden">
                  {detail.trades.length === 0 && (
                    <li className="py-4 text-center text-[11px] text-zinc-500">
                      {deployment.mode === "paper" ? "No paper trades yet." : "Signals only: switch to paper trading to simulate trades."}
                    </li>
                  )}
                  {detail.trades.map((trade) => {
                    const r = trade.riskUsd ? trade.pnl / trade.riskUsd : null;
                    const charted = chartFor === trade.id;
                    return (
                      <li key={trade.id} className="rounded-lg border border-zinc-800 bg-zinc-950/40 p-3 text-[11px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2">
                            <span className={trade.side === "Long" ? "text-emerald-300" : "text-rose-300"}>{trade.side === "Long" ? "▲ Long" : "▼ Short"}</span>
                            <span className="font-mono text-zinc-100">{trade.symbol}</span>
                          </span>
                          {trade.status === "OPEN" ? <StatusPill tone="info">Open</StatusPill> : <span className="text-zinc-400">{trade.exitReason}</span>}
                        </div>
                        <p className="mt-1 text-zinc-500">{dateTime(trade.openedAt)} · {trade.sizeLots} lots</p>
                        <dl className="mt-2 grid grid-cols-3 gap-2 font-mono tabular-nums">
                          <div>
                            <dt className="font-sans text-[10px] text-zinc-500">Entry</dt>
                            <dd className="text-zinc-200">{price(trade.entry, decimalsFor(trade.symbol))}</dd>
                          </div>
                          <div>
                            <dt className="font-sans text-[10px] text-zinc-500">{trade.status === "OPEN" ? "Now" : "Exit"}</dt>
                            <dd className="text-zinc-200">{price(trade.current, decimalsFor(trade.symbol))}</dd>
                          </div>
                          <div className="text-right">
                            <dt className="font-sans text-[10px] text-zinc-500">P&amp;L · R</dt>
                            <dd className={trade.pnl > 0 ? "text-emerald-300" : trade.pnl < 0 ? "text-rose-300" : "text-zinc-200"}>
                              {signedMoney(trade.pnl)} <span className="text-zinc-500">{signedR(r)}</span>
                            </dd>
                          </div>
                        </dl>
                        <button type="button" className="mt-2 text-[11px] text-brand-300 hover:underline" aria-expanded={charted} onClick={() => setChartFor(charted ? null : trade.id)}>
                          {charted ? "Hide chart" : "Show chart"}
                        </button>
                        {charted && (
                          <div className="mt-2">
                            <TradeChart
                              timeframe={storedTimeframe(deployment.entryTimeframe)}
                              trade={{
                                symbol: trade.symbol,
                                direction: trade.side === "Long" ? "long" : "short",
                                entry: { time: trade.openedAt, price: trade.entry },
                                exit: trade.status === "CLOSED" && trade.closedAt ? { time: trade.closedAt, price: trade.current } : null,
                                stop: trade.stop,
                                target: trade.target,
                                decimals: decimalsFor(trade.symbol),
                              }}
                            />
                            <TradeExplanation trade={trade} />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <table className="hidden w-full min-w-[680px] sm:table">
                  <thead className="sticky top-0 bg-zinc-950">
                    <tr><th className={th}>Opened</th><th className={th}>Market</th><th className={th}>Side</th><th className={thNum}>Lots</th><th className={thNum}>Entry</th><th className={thNum}>Now / exit</th><th className={th}>Exit</th><th className={thNum}>R</th><th className={thNum}>P&L</th><th className={th}><span className="sr-only">Chart</span></th></tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-900">
                    {detail.trades.length === 0 && <EmptyRow columns={10} text={deployment.mode === "paper" ? "No paper trades yet." : "Signals only: switch to paper trading to simulate trades."} />}
                    {detail.trades.map((trade) => {
                      const r = trade.riskUsd ? trade.pnl / trade.riskUsd : null;
                      const charted = chartFor === trade.id;
                      return (
                        <Fragment key={trade.id}>
                          <tr>
                            <td className={td}>{dateTime(trade.openedAt)}</td>
                            <td className={`${td} font-mono`}>{trade.symbol}</td>
                            <td className={td}>{trade.side === "Long" ? "▲ Long" : "▼ Short"}</td>
                            <td className={tdNum}>{trade.sizeLots}</td>
                            <td className={tdNum}>{price(trade.entry, decimalsFor(trade.symbol))}</td>
                            <td className={tdNum}>{price(trade.current, decimalsFor(trade.symbol))}</td>
                            <td className={td}>{trade.status === "OPEN" ? <StatusPill tone="info">Open</StatusPill> : trade.exitReason}</td>
                            <td className={tdNum}>{signedR(r)}</td>
                            <td className={`${tdNum} ${trade.pnl > 0 ? "text-emerald-300" : trade.pnl < 0 ? "text-rose-300" : ""}`}>{signedMoney(trade.pnl)}</td>
                            <td className={td}>
                              <button type="button" className="text-[11px] text-brand-300 hover:underline" aria-expanded={charted} onClick={() => setChartFor(charted ? null : trade.id)}>
                                {charted ? "Hide" : "Chart"}
                              </button>
                            </td>
                          </tr>
                          {charted && (
                            <tr>
                              <td colSpan={10} className="px-3 pb-3 pt-1">
                                <TradeChart
                                  timeframe={storedTimeframe(deployment.entryTimeframe)}
                                  trade={{
                                    symbol: trade.symbol,
                                    direction: trade.side === "Long" ? "long" : "short",
                                    entry: { time: trade.openedAt, price: trade.entry },
                                    exit: trade.status === "CLOSED" && trade.closedAt ? { time: trade.closedAt, price: trade.current } : null,
                                    stop: trade.stop,
                                    target: trade.target,
                                    decimals: decimalsFor(trade.symbol),
                                  }}
                                />
                                <TradeExplanation trade={trade} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </Tabs.Content>

              <Tabs.Content value="history" className="max-h-80 overflow-y-auto pt-3 focus:outline-none">
                <ol className="space-y-2 border-l border-zinc-800 pl-4">
                  {detail.events.map((event) => (
                    <li key={event.id} className="relative text-[11px]">
                      <span className="absolute -left-[1.3rem] top-1.5 h-1.5 w-1.5 rounded-full bg-zinc-600" aria-hidden="true" />
                      <span className="text-zinc-200">{eventLabel(event)}</span>
                      <span className="ml-2 text-zinc-500">{dateTime(event.createdAt)}</span>
                    </li>
                  ))}
                </ol>
              </Tabs.Content>
            </Tabs.Root>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-4">
              <div className="flex gap-2">
                {deployment.status === "active" ? (
                  <Button variant="secondary" size="sm" disabled={busy} onClick={() => void change({ action: "pause" })}>
                    <Pause size={13} aria-hidden="true" /> Pause
                  </Button>
                ) : (
                  <Button size="sm" disabled={busy} onClick={() => void change({ action: "resume" })}>
                    <Play size={13} aria-hidden="true" /> Resume
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => void change({ action: "set_mode", mode: deployment.mode === "signals" ? "paper" : "signals" })}
                >
                  {deployment.mode === "broker"
                    ? "Stop placing orders (signals only)"
                    : deployment.mode === "paper"
                      ? "Switch to signals only"
                      : "Switch to paper trading"}
                </Button>
              </div>
              {confirmStop ? (
                <div className="flex items-center gap-2 text-[11px] text-zinc-300">
                  Stop for good? Open paper trades stay open until they exit.
                  <Button variant="destructive" size="sm" disabled={busy} onClick={() => void change({ action: "stop" })}>Stop strategy</Button>
                  <Button variant="ghost" size="sm" onClick={() => setConfirmStop(false)}>Keep running</Button>
                </div>
              ) : (
                <Button variant="ghost" size="sm" className="text-rose-200" disabled={busy} onClick={() => setConfirmStop(true)}>
                  <Square size={12} aria-hidden="true" /> Stop
                </Button>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
