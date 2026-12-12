"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { getInstrument } from "@trademind/shared/instruments/registry";
import { strategiesApi, type Deployment, type SignalReview, type StrategySignal } from "@/lib/client/strategies-api";
import { dateTime, price, relativeTime } from "@/lib/client/format";
import { PanelTitle } from "../pages/shared";
import { StatusPill } from "../ui/status-pill";
import { StackTable } from "../ui/stack-table";
import { useFeatures } from "@/lib/client/use-features";

const REFRESH_MS = 60_000;
const th = "px-3 py-1.5 text-left text-[10px] font-medium text-zinc-500";
const thNum = `${th} text-right`;
const td = "px-3 py-2 text-[11px] text-zinc-300";
const tdNum = `${td} text-right font-mono tabular-nums`;

/**
 * Signals from the strategies the user is running, at the top of the Signals
 * page. Each one is the strategy's own decision on a closed candle; nothing
 * here is an AI opinion.
 */
export function UserSignalsPanel() {
  // Paid AI reviews are off unless NEXT_PUBLIC_AI_REVIEWS_ENABLED is true.
  const aiReviews = useFeatures()?.aiReviews ?? false;
  const [signals, setSignals] = useState<StrategySignal[] | null>(null);
  const [deployments, setDeployments] = useState<Map<string, Deployment>>(new Map());
  const [error, setError] = useState("");
  const [reviews, setReviews] = useState<Record<string, SignalReview | { error: string } | "loading">>({});

  async function explain(signalId: string) {
    if (reviews[signalId] && reviews[signalId] !== "loading" && !("error" in (reviews[signalId] as object))) {
      setReviews(({ [signalId]: _open, ...rest }) => rest);
      return;
    }
    setReviews((current) => ({ ...current, [signalId]: "loading" }));
    try {
      const { review } = await strategiesApi.review(signalId);
      setReviews((current) => ({ ...current, [signalId]: review }));
    } catch (cause) {
      setReviews((current) => ({ ...current, [signalId]: { error: cause instanceof Error ? cause.message : "Unavailable." } }));
    }
  }

  const load = useCallback(async () => {
    try {
      const [list, overview] = await Promise.all([strategiesApi.signals(), strategiesApi.overview()]);
      const running = [
        ...overview.strategies.flatMap((row) => (row.deployment ? [row.deployment] : [])),
        ...overview.orphanedDeployments.map((item) => item.deployment),
      ];
      setDeployments(new Map(running.map((deployment) => [deployment.id, deployment])));
      setSignals(list.signals);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your strategy signals could not be loaded.");
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const running = [...deployments.values()].filter((deployment) => deployment.status === "active");

  return (
    <section className="panel" aria-label="Signals from your strategies">
      <PanelTitle
        title="Your strategies"
        subtitle={running.length > 0 ? `${running.length} running · checked ${relativeTime(running[0]?.lastRunAt ?? null)}` : "Signals from the strategies you run"}
        action={<Link href="/strategies" className="secondary-button">My strategies</Link>}
      />
      {error && <p className="mt-2 text-[11px] text-rose-300" role="alert">{error}</p>}
      {!signals && !error && <div className="mt-3 h-16 animate-pulse rounded bg-zinc-900/60" aria-label="Loading" />}
      {signals && running.length === 0 && signals.length === 0 && (
        <p className="mt-3 text-[11px] text-zinc-400">
          Run one of your strategies to see its signals here the moment a candle closes.{" "}
          <Link href="/strategies" className="text-brand-300 hover:underline">Choose a strategy</Link>
        </p>
      )}
      {signals && signals.length === 0 && running.length > 0 && (
        <p className="mt-3 text-[11px] text-zinc-400">No signals yet. Your entry conditions have not been met on a closed candle.</p>
      )}
      {signals && signals.length > 0 && (
        <div className="mt-2 max-h-72 overflow-auto">
          <StackTable className="w-full min-w-160">
            <thead className="sticky top-0 bg-[var(--surface)]">
              <tr>
                <th className={th}>Candle</th><th className={th}>Strategy</th><th className={th}>Market</th><th className={th}>Side</th>
                <th className={thNum}>Entry</th><th className={thNum}>Stop</th><th className={thNum}>Target</th><th className={thNum}>R:R</th><th className={th}>Outcome</th><th className={th}><span className="sr-only">Explain</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-900">
              {signals.slice(0, 25).map((signal) => {
                const decimals = getInstrument(signal.symbol)?.priceDecimals ?? 5;
                const review = reviews[signal.id];
                return (
                  <Fragment key={signal.id}>
                  <tr>
                    <td className={td}>{dateTime(signal.signalTime)} <span className="text-zinc-500">{signal.entryTimeframe}</span></td>
                    <td className={td}>{deployments.get(signal.deploymentId)?.name ?? "Stopped strategy"}</td>
                    <td className={`${td} font-mono`}>{signal.symbol}</td>
                    <td className={td}>
                      <StatusPill tone={signal.direction === "BUY" ? "positive" : "negative"} dot={false}>
                        {signal.direction === "BUY" ? "▲ Buy" : "▼ Sell"}
                      </StatusPill>
                    </td>
                    <td className={tdNum}>{price(signal.entryReference, decimals)}</td>
                    <td className={tdNum}>{price(signal.stopLoss, decimals)}</td>
                    <td className={tdNum}>{price(signal.takeProfit, decimals)}</td>
                    <td className={tdNum}>{signal.riskReward === null ? "–" : signal.riskReward.toFixed(2)}</td>
                    <td className={td} title={signal.statusReason ?? undefined}>
                      {signal.status === "FILLED" ? "Paper trade opened" : signal.status === "SKIPPED" ? <span className="text-zinc-400">Skipped</span> : "Signal"}
                    </td>
                    <td className={`${td} text-right`}>
                      {aiReviews && (
                        <button
                          type="button"
                          onClick={() => void explain(signal.id)}
                          disabled={review === "loading"}
                          aria-expanded={Boolean(review && review !== "loading" && !("error" in review))}
                          className="text-[11px] text-brand-300 hover:underline disabled:text-zinc-500"
                        >
                          {review === "loading" ? "Reading…" : review && !("error" in review) ? "Hide" : "Explain"}
                        </button>
                      )}
                    </td>
                  </tr>
                  {review && review !== "loading" && (
                    <tr>
                      <td colSpan={10} className="bg-zinc-950/50 px-3 py-3">
                        {"error" in review ? (
                          <p className="text-[11px] text-rose-300" role="alert">{review.error}</p>
                        ) : (
                          <div className="grid gap-3 text-[11px] leading-5 md:grid-cols-[10rem_1fr_1fr]">
                            <div>
                              <StatusPill tone={review.fit === "Clear example" ? "positive" : review.fit === "Borderline" ? "warning" : "negative"}>{review.fit}</StatusPill>
                              <p className="mt-1 text-[10px] text-zinc-500">How cleanly this matches your rules</p>
                            </div>
                            <div>
                              <p className="text-zinc-200">{review.summary}</p>
                              <ul className="mt-1 list-disc pl-4 text-zinc-400">{review.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
                            </div>
                            <div>
                              {review.riskFlags.length > 0 && (
                                <>
                                  <p className="text-[10px] font-medium text-amber-200">Worth noticing</p>
                                  <ul className="list-disc pl-4 text-zinc-400">{review.riskFlags.map((flag) => <li key={flag}>{flag}</li>)}</ul>
                                </>
                              )}
                              <p className="mt-2 text-[10px] text-zinc-500">AI explanation only. Your strategy&apos;s rules decide every trade.</p>
                            </div>
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </StackTable>
        </div>
      )}
    </section>
  );
}
