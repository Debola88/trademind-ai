"use client";

import { useEffect, useMemo, useState } from "react";
import { Lock, Search, X } from "lucide-react";
import { marketStatus } from "@trademind/shared/instruments/trading-hours";
import type { MarketView, MarketsState } from "@/lib/client/use-markets";
import { shortDuration } from "@/lib/client/format-time";
import { cn } from "../ui/button";
import { MarketDetails } from "./market-details";

type Props = {
  state: MarketsState;
  value: string[];
  onChange: (symbols: string[]) => void;
  max?: number;
  disabled?: boolean;
};

/** Re-renders once a minute so open/closed labels stay current. */
function useMinuteClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function StatusLabel({ market, now }: { market: MarketView; now: Date }) {
  const status = marketStatus(market, now);
  const until = status.changesAt ? shortDuration(status.changesAt.getTime() - now.getTime()) : null;
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap text-[10px] text-zinc-400">
      <span className={cn("h-1.5 w-1.5 rounded-full", status.open ? "bg-emerald-400" : "bg-zinc-600")} aria-hidden="true" />
      {status.open ? "Open" : "Closed"}
      {until && <span className="text-zinc-500">· {status.open ? "closes" : "opens"} in {until}</span>}
    </span>
  );
}

/**
 * Choose the markets to test or trade: grouped by asset class, searchable,
 * with live open/closed status and the contract details one click away.
 */
/** "Sep 2023", or with the time for the latest candle: "1 Dec, 10:00". */
const historyDate = (iso: string, withTime = false) =>
  new Date(iso).toLocaleString("en-GB", withTime ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } : { month: "short", year: "numeric" });

export function InstrumentPicker({ state, value, onChange, max = 4, disabled = false }: Props) {
  const now = useMinuteClock();
  const [query, setQuery] = useState("");
  const classes = useMemo(
    () => Object.keys(state.assetClassLabels).filter((key) => state.markets.some((market) => market.assetClass === key)),
    [state],
  );
  const [tab, setTab] = useState<string>("all");
  const bySymbol = useMemo(() => new Map(state.markets.map((market) => [market.symbol, market])), [state]);

  const visible = state.markets.filter((market) => {
    if (tab !== "all" && market.assetClass !== tab) return false;
    const needle = query.trim().toLowerCase();
    return !needle || market.symbol.toLowerCase().includes(needle) || market.name.toLowerCase().includes(needle);
  });

  const full = value.length >= max;
  const toggle = (symbol: string) =>
    onChange(value.includes(symbol) ? value.filter((item) => item !== symbol) : full ? value : [...value, symbol]);

  return (
    <div className="min-w-0 rounded-lg border border-zinc-800 bg-zinc-950/40">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-3 py-2">
        <span id="market-picker-label" className="text-[11px] font-medium text-zinc-300">Markets</span>
        <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
          {value.length} of {max} selected
        </span>
      </div>

      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5 border-b border-zinc-800 px-3 py-2" aria-label="Selected markets">
          {value.map((symbol) => (
            <li key={symbol}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => toggle(symbol)}
                className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-zinc-100 hover:border-zinc-500 disabled:opacity-50"
                aria-label={`Remove ${symbol}`}
              >
                {symbol}
                <X size={11} aria-hidden="true" className="text-zinc-500" />
              </button>
              <span className="sr-only">{bySymbol.get(symbol)?.name}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2 px-3 pt-2">
        <div role="tablist" aria-label="Asset class" className="flex flex-wrap gap-1">
          {["all", ...classes].map((key) => (
            <button
              key={key}
              role="tab"
              type="button"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn(
                "rounded px-2 py-1 text-[11px] transition-colors",
                tab === key ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:text-zinc-200",
              )}
            >
              {key === "all" ? "All" : state.assetClassLabels[key]}
            </button>
          ))}
        </div>
        <label className="ml-auto flex h-7 min-w-40 flex-1 items-center gap-1.5 rounded border border-zinc-800 bg-zinc-950/70 px-2 text-zinc-500 focus-within:border-zinc-600 sm:max-w-52">
          <Search size={12} aria-hidden="true" />
          <span className="sr-only">Search markets</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search"
            className="h-full min-w-0 flex-1 bg-transparent text-[11px] text-zinc-100 outline-none placeholder:text-zinc-600"
          />
        </label>
      </div>

      <ul className="mt-2 max-h-64 overflow-y-auto px-1 pb-1" aria-labelledby="market-picker-label">
        {visible.length === 0 && <li className="px-3 py-6 text-center text-[11px] text-zinc-500">No markets match “{query}”.</li>}
        {visible.map((market) => {
          const checked = value.includes(market.symbol);
          const locked = !market.includedInPlan;
          const noData = !market.hasData;
          const blocked = disabled || locked || noData || (!checked && full);
          return (
            <li key={market.symbol} className="flex items-center gap-2 rounded px-2 hover:bg-zinc-900/70">
              <label className={cn("flex min-w-0 flex-1 items-center gap-3 py-1.5", blocked && !checked ? "cursor-not-allowed" : "cursor-pointer")}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={blocked && !checked}
                  onChange={() => toggle(market.symbol)}
                  className="h-3.5 w-3.5 shrink-0 accent-brand-300"
                />
                <span className="w-20 shrink-0 font-mono text-[12px] text-zinc-100">{market.symbol}</span>
                <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-400">{market.name}</span>
                {noData && !locked ? (
                  <span className="rounded border border-zinc-800 px-1.5 py-px text-[10px] text-zinc-500" title="Price history for this market has not been loaded yet, so it cannot be tested or run.">
                    No data yet
                  </span>
                ) : locked ? (
                  <span className="inline-flex items-center gap-1 rounded border border-zinc-700 px-1.5 py-px text-[10px] text-zinc-400" title="Included in Pro">
                    <Lock size={10} aria-hidden="true" /> Pro
                  </span>
                ) : (
                  <>
                    {market.history && (
                      <span
                        className="hidden shrink-0 font-mono text-[10px] text-zinc-500 tabular-nums md:inline"
                        title={`Price history from ${historyDate(market.history.from)}. Latest candle ${historyDate(market.history.latestCandleAt, true)}.`}
                      >
                        since {historyDate(market.history.from)}
                      </span>
                    )}
                    <span className="hidden sm:inline"><StatusLabel market={market} now={now} /></span>
                  </>
                )}
              </label>
              <MarketDetails market={market} />
            </li>
          );
        })}
      </ul>
      {full && <p className="border-t border-zinc-800 px-3 py-1.5 text-[10px] text-zinc-500">Up to {max} markets per test. Remove one to choose another.</p>}
    </div>
  );
}
