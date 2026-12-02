"use client";

import { Check, X } from "lucide-react";
import { getInstrument } from "@trademind/shared/instruments/registry";
import { isMarketOpen } from "@trademind/shared/instruments/trading-hours";
import type { Deployment, MarketCheck, StrategySignal } from "@/lib/client/strategies-api";
import { dateTime, price } from "@/lib/client/format";
import { PanelTitle } from "@/components/pages/shared";
import { cn } from "@/components/ui/button";

// Technical Signals for one of the user's running strategies: each market it
// watches, with what its newest closed candle showed and why.

const decimals = (symbol: string) => getInstrument(symbol)?.priceDecimals ?? 5;

function minutesAgo(iso: string, now: number) {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
}

function Rules({ title, rules }: { title: string; rules: MarketCheck["rules"]["long"] }) {
  if (rules.length === 0) return null;
  return (
    <div className="mt-2">
      <p className="text-[10px] font-medium uppercase tracking-wide text-zinc-500">{title}</p>
      <ul className="mt-1 space-y-1">
        {rules.map((rule, index) => (
          <li key={index} className="flex items-start gap-1.5 text-[11.5px] leading-5">
            {rule.met ? (
              <Check size={13} className="mt-0.75 shrink-0 text-emerald-300" aria-label="Met" />
            ) : (
              <X size={13} className="mt-0.75 shrink-0 text-zinc-600" aria-label="Not met" />
            )}
            <span className={rule.met ? "text-zinc-200" : "text-zinc-500"}>{rule.rule}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function MarketCard({ symbol, check, deployment, now }: { symbol: string; check: MarketCheck | undefined; deployment: Deployment; now: number }) {
  const instrument = getInstrument(symbol);
  const open = instrument ? isMarketOpen(instrument, new Date(now)) : true;
  const setup = check?.setup ?? null;
  const status = !check
    ? { label: "Waiting for first check", tone: "text-zinc-400 border-zinc-700" }
    : setup
      ? { label: setup.direction === "BUY" ? "▲ Buy setup" : "▼ Sell setup", tone: setup.direction === "BUY" ? "text-emerald-300 border-emerald-400/40" : "text-rose-300 border-rose-400/40" }
      : !open
        ? { label: "Market closed", tone: "text-zinc-400 border-zinc-700" }
        : { label: "No setup", tone: "text-zinc-300 border-zinc-700" };

  return (
    <article className="rounded-2xl border border-zinc-800 bg-linear-to-br from-zinc-900/80 to-zinc-950/80 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-mono text-[16px] font-semibold text-zinc-50">{symbol}</h3>
          {instrument && instrument.name !== symbol && <p className="truncate text-[11px] text-zinc-500">{instrument.name}</p>}
        </div>
        <span className={cn("shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium", status.tone)}>{status.label}</span>
      </div>

      {check ? (
        <p className="mt-2 text-[11px] text-zinc-500">
          {deployment.entryTimeframe} candle of {dateTime(check.candleTime ?? check.checkedAt)} · checked {minutesAgo(check.checkedAt, now)}
        </p>
      ) : (
        <p className="mt-2 text-[11px] leading-5 text-zinc-500">The strategy checks this market each time a {deployment.entryTimeframe} candle closes.</p>
      )}

      {setup && (
        <dl className="mt-3 grid grid-cols-3 gap-2 rounded-lg border border-zinc-800 p-2.5">
          {[
            ["Entry", price(setup.entry, decimals(symbol))],
            ["Stop", price(setup.stop, decimals(symbol))],
            ["Target", setup.target === null ? "By exit rule" : price(setup.target, decimals(symbol))],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-[10px] text-zinc-500">{label}</dt>
              <dd className="font-mono text-[12.5px] tabular-nums text-zinc-100">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {check && !setup && check.blockedBy && <p className="mt-3 text-[12px] leading-5 text-zinc-300">{check.blockedBy}</p>}
      {check && (
        <>
          <Rules title="Buy rules" rules={check.rules.long} />
          <Rules title="Sell rules" rules={check.rules.short} />
        </>
      )}
    </article>
  );
}

const STATUS_WORDS = { NEW: "Signal", FILLED: "Traded", SKIPPED: "Skipped" } as const;

export function StrategyChecks({ deployment, checks, signals }: { deployment: Deployment; checks: MarketCheck[]; signals: StrategySignal[] }) {
  const now = Date.now();
  const bySymbol = new Map(checks.map((check) => [check.symbol, check]));
  const recent = signals.slice(0, 8);
  return (
    <>
      <section className="panel">
        <PanelTitle
          title={`${deployment.name}: market by market`}
          subtitle={`What the newest closed ${deployment.entryTimeframe} candle showed on each market it runs on, and which of its rules held.`}
        />
        {deployment.status === "paused" && (
          <p className="mt-2 rounded-lg border border-amber-400/30 bg-amber-950/20 px-3 py-2 text-[11.5px] text-amber-100">
            Paused{deployment.pausedReason ? `: ${deployment.pausedReason}` : ""}. These are its last checks; resume it in My Strategies to keep checking.
          </p>
        )}
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {deployment.instruments.map((symbol) => (
            <MarketCard key={symbol} symbol={symbol} check={bySymbol.get(symbol)} deployment={deployment} now={now} />
          ))}
        </div>
      </section>
      <section className="panel">
        <PanelTitle title="Recent signals" subtitle="Every setup it found, and what was done with it" />
        {recent.length === 0 ? (
          <p className="mt-3 text-[12px] text-zinc-500">No signals yet. A signal appears when all of its entry rules hold on a closed candle.</p>
        ) : (
          <ul className="mt-2 divide-y divide-zinc-900">
            {recent.map((signal) => (
              <li key={signal.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-[12px]">
                <span className="flex items-center gap-2">
                  <span className={signal.direction === "BUY" ? "text-emerald-300" : "text-rose-300"}>{signal.direction === "BUY" ? "▲" : "▼"}</span>
                  <span className="font-mono text-zinc-100">{signal.symbol}</span>
                  <span className="text-zinc-500">{dateTime(signal.signalTime)}</span>
                </span>
                <span className="font-mono text-[11px] tabular-nums text-zinc-400">
                  {price(signal.entryReference, decimals(signal.symbol))} · stop {price(signal.stopLoss, decimals(signal.symbol))}
                </span>
                <span className="text-[11px] text-zinc-400" title={signal.statusReason ?? undefined}>
                  {STATUS_WORDS[signal.status]}{signal.status === "SKIPPED" && signal.statusReason ? `: ${signal.statusReason}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
