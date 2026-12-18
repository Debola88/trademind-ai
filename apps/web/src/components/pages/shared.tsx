"use client";

import { formatDate, formatDateTime } from "@/lib/client/format";
import { BRAND_NAME } from "@trademind/shared/brand";
import { getInstrument } from "@trademind/shared/instruments/registry";
import { useEffect, useState } from "react";
import { PriceChart } from "@/components/charts/price-chart";
import { TradeCard } from "@/components/ui/trade-card";
import type { ElementType, ReactNode } from "react";
import type { MarketCandle, MarketDataResponse, Position, Signal } from "@trademind/shared/trademind-types";
import { calculatePaperTradePnl } from "@trademind/shared/paper-trade-math";
import { AlertTriangle, ChevronRight, Clock3, RotateCcw, TrendingDown, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/**
 * A small set of mutually exclusive filters: pills on wider screens, a
 * dropdown on phones, where a row of pills squeezes into the panel header.
 */
export function ChoiceSwitch<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<readonly [T, string]>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="choice-switch">
      <div className="filter-pills" role="group" aria-label={label}>
        {options.map(([option, text]) => (
          <Button
            key={option}
            variant="ghost"
            size="sm"
            aria-pressed={value === option}
            onClick={() => onChange(option)}
            className={`h-auto rounded-sm px-2.25 py-1.5 text-[10px] ${value === option ? "selected bg-zinc-800 text-brand-300" : "text-zinc-400"}`}
          >
            {text}
          </Button>
        ))}
      </div>
      <Select value={value} onValueChange={(next) => onChange(next as T)}>
        <SelectTrigger className="input-control choice-select" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map(([option, text]) => (
            <SelectItem key={option} value={option}>{text}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export const pairDetails: Record<string, { label: string; symbol: string }> = {
  "EUR/USD": { label: "Euro / US Dollar", symbol: "€" },
  "GBP/USD": { label: "British Pound / US Dollar", symbol: "£" },
  "USD/JPY": { label: "US Dollar / Japanese Yen", symbol: "¥" },
  "AUD/USD": { label: "Australian Dollar / US Dollar", symbol: "A$" },
};

/** Decimal places a market's prices are shown with (5 for EUR/USD, 2 for gold, 1 for US500). */
export function priceDigits(pair: string) {
  return getInstrument(pair)?.priceDecimals ?? (pair.endsWith("JPY") ? 3 : 5);
}

export function formatPrice(pair: string, value: number) {
  return value.toFixed(priceDigits(pair));
}

export function estimateFxRiskUsd(
  pair: string,
  entry: number,
  level: number,
  lots: number,
) {
  return Math.abs(
    calculatePaperTradePnl({
      symbol: pair,
      side: "Long",
      sizeLots: lots,
      entry,
      price: level,
    }),
  );
}

export function money(value: number) {
  return `${value < 0 ? "−" : "+"}$${Math.abs(value).toFixed(2)}`;
}
export function cx(...classes: Array<string | false | undefined>) {
  return classes.filter(Boolean).join(" ");
}


export function MetricCard({
  label,
  value,
  change,
  icon: Icon,
  tone = "blue",
  foot,
}: {
  label: string;
  value: string;
  change?: string;
  icon: ElementType;
  tone?: string;
  foot: string;
}) {
  return (
    <section className="metric-card">
      <div className="metric-top">
        <span>{label}</span>
        <span className={cx("metric-icon", tone)}>
          <Icon size={16} />
        </span>
      </div>
      <div className="metric-value-row">
        <strong>{value}</strong>
        {change && (
          <span
            className={cx(
              "metric-change",
              change.startsWith("-") ? "red" : "green",
            )}
          >
            {change}
          </span>
        )}
      </div>
      <div className="metric-foot">{foot}</div>
    </section>
  );
}

/**
 * Shown on every page that displays strategy signals or trades. None of the
 * strategies tested so far has passed the walk-forward go-live gate.
 */
export function ExperimentalNotice({ subject = "These signals" }: { subject?: string }) {
  return (
    <section className="panel" role="note" aria-label="Experimental strategy notice">
      <p className="micro-disclaimer red">
        <AlertTriangle className="inline h-3.5 w-3.5 align-[-2px]" aria-hidden="true" />{" "}
        Experimental: {subject} come from an unproven strategy that has not passed
        walk-forward testing after costs. They are not recommendations or financial advice;
        do not trade real money from them.
      </p>
    </section>
  );
}

export function PanelTitle({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="panel-title">
      <div>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function CandlestickChartView({
  pair,
  timeframe,
}: {
  pair: string;
  timeframe: string;
}) {
  const [data, setData] = useState<MarketDataResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [hoveredCandle, setHoveredCandle] =
    useState<MarketCandle | null>(null);

  useEffect(() => {
    let disposed = false;
    let inFlight = false;
    let hasLoadedOnce = false;
    let activeController: AbortController | null = null;

    setData(null);
    setLoading(true);
    setError(null);
    setHoveredCandle(null);

    async function loadMarketData() {
      if (disposed || inFlight) return;
      inFlight = true;
      const controller = new AbortController();
      activeController = controller;
      let timedOut = false;
      const timeoutId = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 15_000);

      if (!hasLoadedOnce) {
        setLoading(true);
      }

      try {
        const params = new URLSearchParams({
          symbol: pair,
          timeframe,
        });
        // On a phone a month of intraday candles is too dense to read: start with about ten days.
        if (typeof window !== "undefined" && window.innerWidth < 640 && timeframe !== "1D" && timeframe !== "1day") params.set("days", "10");

        const response = await fetch(
          `/api/market?${params.toString()}`,
          {
            signal: controller.signal,
            cache: "no-store",
          },
        );

        let result;
        try {
          result = await response.json();
        } catch {
          if (!response.ok) {
            throw new Error(
              "Prices could not be loaded right now. Try again in a moment.",
            );
          }
          throw new Error("Prices could not be loaded right now. Try again in a moment.");
        }

        if (!response.ok) {
          throw new Error(
            result.error ?? "Unable to load market data.",
          );
        }

        if (
          !Array.isArray(result.candles) ||
          result.candles.length === 0
        ) {
          throw new Error("No candlestick data is available.");
        }

        const candles: MarketCandle[] = result.candles;
        const validCandles = candles.every(
          (candle: MarketCandle) =>
            [candle.open, candle.high, candle.low, candle.close].every(
              Number.isFinite,
            ) &&
            candle.high >= candle.low &&
            candle.high >= candle.open &&
            candle.high >= candle.close &&
            candle.low <= candle.open &&
            candle.low <= candle.close &&
            typeof candle.time === "string",
        );

        if (!validCandles || !Number.isFinite(result.storedPrice)) {
          throw new Error(
            "The provider returned invalid candle values.",
          );
        }

        if (disposed || controller.signal.aborted) return;
        setData({
          ...result,
          candles: [...candles].sort((a, b) =>
            a.time.localeCompare(b.time),
          ),
        });
        setError(null);
        hasLoadedOnce = true;
      } catch (err) {
        if (timedOut) {
          if (!disposed) {
            setError(
              "Prices are taking too long to load. Try again in a moment.",
            );
            setData(null);
          }
          return;
        }
        if (
          err instanceof Error &&
          err.name === "AbortError"
        ) {
          return;
        }

        const message =
          err instanceof Error
            ? err.message
            : "An unexpected market data error occurred.";

        if (!disposed && !hasLoadedOnce) {
          setError(message);
          setData(null);
        } else if (!disposed) {
          // Preserve the last good chart during a temporary polling failure.
          console.warn(`${BRAND_NAME} market candle refresh failed:`, message);
        }
      } finally {
        window.clearTimeout(timeoutId);
        inFlight = false;
        if (activeController === controller) {
          activeController = null;
        }
        if (!disposed && (!controller.signal.aborted || timedOut)) {
          setLoading(false);
        }
      }
    }

    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") {
        void loadMarketData();
      }
    };

    void loadMarketData();
    const pollId = window.setInterval(refreshWhenVisible, 60_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);

    return () => {
      disposed = true;
      window.clearInterval(pollId);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      activeController?.abort();
    };
  }, [pair, timeframe, retry]);


  const digits = priceDigits(pair);

  const formatPrice = (price: number) =>
    price.toFixed(digits);

  const formatCandleTime = (time: string) => {
    const normalizedTime = time.includes("T")
      ? time
      : `${time.replace(" ", "T")}Z`;

    const parsed = new Date(normalizedTime);

    if (Number.isNaN(parsed.getTime())) {
      return time;
    }

    return parsed.toLocaleString("en-GB", {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
      timeZoneName: "short",
    });
  };

  const formatWatTime = (time: string | null) => {
    if (!time || !Number.isFinite(Date.parse(time))) return "Unavailable";
    return `${new Intl.DateTimeFormat("en-NG", {
      timeZone: "Africa/Lagos",
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(time))} WAT`;
  };

  if (loading && !data) {
    return (
      <div className="candle-chart flex min-h-77.5 items-center justify-center">
        <p className="text-sm text-zinc-400">
          <span className="mr-2 inline-block animate-pulse">
            ●
          </span>
          Loading {pair} market candles...
        </p>
      </div>
    );
  }

  if (error || !data?.candles.length) {
    return (
      <div className="candle-chart flex min-h-77.5 flex-col items-center justify-center gap-3 p-6">
        <AlertTriangle
          size={24}
          className="text-amber-400"
        />

        <p className="text-center text-sm text-zinc-300">
          {error ?? "Market data is currently unavailable."}
        </p>

        <Button
          type="button"
          variant="secondary"
          className="button secondary-button h-auto px-3 py-2.25 text-[11px]"
          onClick={() => setRetry((value) => value + 1)}
        >
          <RotateCcw size={14} />
          Retry
        </Button>
      </div>
    );
  }

  const activeCandle = hoveredCandle;

  return (
    <div
      className="candle-chart relative"
      onMouseLeave={() => setHoveredCandle(null)}
    >
      {/* Chart identification */}
      <div className="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-zinc-200">
          {pair}
        </span>

        <span className="text-zinc-400">
          {timeframe}
        </span>

        <span className="rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[10px] text-zinc-400">
          Closed candles
        </span>
      </div>

      {/* Hover information tooltip */}
      {activeCandle && (
        <div className="pointer-events-none absolute left-3 top-12 z-20 rounded-lg border border-zinc-700 bg-zinc-950/95 p-3 text-xs shadow-xl">
          <div className="mb-2 font-medium text-zinc-200">
            {formatCandleTime(activeCandle.time)}
          </div>

          <div className="grid grid-cols-2 gap-x-5 gap-y-1.5">
            <span className="text-zinc-400">
              Open
            </span>

            <span className="text-right font-mono text-zinc-100">
              {formatPrice(activeCandle.open)}
            </span>

            <span className="text-zinc-400">
              High
            </span>

            <span className="text-right font-mono text-emerald-400">
              {formatPrice(activeCandle.high)}
            </span>

            <span className="text-zinc-400">
              Low
            </span>

            <span className="text-right font-mono text-rose-400">
              {formatPrice(activeCandle.low)}
            </span>

            <span className="text-zinc-400">
              Close
            </span>

            <span
              className={`text-right font-mono ${
                activeCandle.close >= activeCandle.open
                  ? "text-emerald-400"
                  : "text-rose-400"
              }`}
            >
              {formatPrice(activeCandle.close)}
            </span>

            <span className="text-zinc-400">
              Direction
            </span>

            <span
              className={`text-right font-semibold ${
                activeCandle.close >= activeCandle.open
                  ? "text-emerald-400"
                  : "text-rose-400"
              }`}
            >
              {activeCandle.close >= activeCandle.open
                ? "BULLISH"
                : "BEARISH"}
            </span>
          </div>
        </div>
      )}

      <PriceChart
        candles={data.candles}
        lastClose={data.storedPrice}
        decimals={priceDigits(pair)}
        onHover={setHoveredCandle}
        className="price-canvas"
      />

      {/* Chart footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-3 text-xs text-zinc-400">
        <span>
          {activeCandle
            ? "Selected candle close: "
            : "Latest stored candle close: "}

          <strong className="text-zinc-200">
            {formatPrice(
              activeCandle?.close ?? data.storedPrice,
            )}
          </strong>
        </span>

        <span>
          {formatCandleTime(data.candles[0]?.time)} –{" "}
          {formatCandleTime(data.candles[data.candles.length - 1]?.time)}
        </span>
      </div>

      <div
        className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-zinc-800 px-3 py-2 text-[10px] text-zinc-400"
        role="status"
      >
        <strong className={data.freshness.status === "FRESH" ? "text-emerald-400" : "text-red-400"}>
          {data.freshness.status === "FRESH" ? "STORED DATA FRESH" : "DATA STALE"}
        </strong>
        <span>Prices last updated: {formatWatTime(data.fetchedAt)}</span>
        <span>
          Latest {timeframe} candle: {formatWatTime(data.latestCandleAt)}
        </span>
        <span>
          Latest completed {timeframe} close:{" "}
          {formatWatTime(data.latestClosedCandleCloseAt)}
        </span>
        <span>{data.freshness.reason}</span>
        <strong className="text-zinc-300">Stored close is not a live quote.</strong>
      </div>

      {loading && (
        <p className="px-3 pb-2 text-xs text-zinc-400">
          Updating chart...
        </p>
      )}
    </div>
  );
}

export function SignalRow({
  signal,
  onClick,
}: {
  signal: Signal;
  onClick: () => void;
}) {
  return (
    <Button
      variant="ghost"
      className="signal-row h-auto justify-start whitespace-normal rounded-none border-0 px-0 py-3 text-left text-zinc-100"
      onClick={onClick}
    >
      <div className={cx("signal-icon", signal.direction.toLowerCase())}>
        {signal.direction === "BUY" ? (
          <TrendingUp size={16} />
        ) : signal.direction === "SELL" ? (
          <TrendingDown size={16} />
        ) : (
          <Clock3 size={16} />
        )}
      </div>
      <div className="signal-main">
        <div className="signal-name">
          {signal.pair}
          <span
            className={cx("direction-pill", signal.direction.toLowerCase())}
          >
            {signal.direction}
          </span>
        </div>
        <div className="signal-meta">
          {signal.timeframe} timeframe <span>·</span> {signal.passed}/
          {signal.total} rules passed
        </div>
      </div>
      <div className="signal-result">
        <strong>{signal.rsi14.toFixed(1)}</strong>
        <span>RSI (14)</span>
      </div>
      <ChevronRight size={15} className="signal-chevron" />
    </Button>
  );
}

export function PositionsTable({
  positions,
  onClose,
  onJournal,
}: {
  positions: Position[];
  onClose?: (id: string) => void;
  onJournal?: (id: string, journal: string) => void;
}) {
  const actionsFor = (p: Position) =>
    (onClose || onJournal) && (
      <>
        {onJournal && (
          <Dialog>
            <JournalDialog tradeId={p.id} currentNote={p.journal} onSave={(journal) => onJournal(p.id, journal)} />
          </Dialog>
        )}
        {onClose && p.status === "OPEN" && (
          <Button variant="ghost" size="sm" className="text-button h-auto p-0 text-[10px] text-rose-300 hover:bg-transparent hover:text-rose-200" onClick={() => onClose(p.id)}>
            Close
          </Button>
        )}
      </>
    );

  return (
    <>
      {/* Phones: one card per trade instead of a table that scrolls sideways. */}
      <ul className="space-y-2 sm:hidden">
        {positions.map((p) => (
          <TradeCard
            key={p.id}
            market={p.pair}
            side={p.side === "Long" ? "long" : "short"}
            status={p.status === "OPEN" ? "Open" : `Closed${p.closedAt ? ` · ${formatDate(p.closedAt)}` : ""}`}
            fields={[
              { label: "Entry", value: p.entry },
              { label: "Current", value: p.current },
              { label: "Stop loss", value: p.stop },
              { label: "Take profit", value: p.target },
            ]}
            result={{ label: "Paper P&L", value: money(p.pnl), tone: p.pnl >= 0 ? "up" : "down" }}
            actions={actionsFor(p)}
          />
        ))}
      </ul>
      <div className="table-wrap hidden sm:block">
        <table>
          <thead>
            <tr>
              <th>Instrument</th>
              <th>Side</th>
              <th>Entry</th>
              <th>Current</th>
              <th>Stop loss</th>
              <th>Take profit</th>
              <th className="align-right">Sim. P&L</th>
              {(onClose || onJournal) && <th>Journal / action</th>}
            </tr>
          </thead>
          <tbody>
            {positions.map((p) => (
              <tr key={p.id}>
                <td>
                  <strong className="table-pair">{p.pair}</strong>
                  <small>{p.status === "OPEN" ? "Open paper trade" : `Closed · ${p.closedAt ? formatDateTime(p.closedAt) : ""}`}</small>
                </td>
                <td>
                  <span className={cx("direction-pill", p.side.toLowerCase())}>
                    {p.side.toUpperCase()}
                  </span>
                </td>
                <td className="mono">{p.entry}</td>
                <td className="mono">{p.current}</td>
                <td className="mono">{p.stop}</td>
                <td className="mono">{p.target}</td>
                <td
                  className={cx("align-right mono", p.pnl >= 0 ? "green" : "red")}
                >
                  {money(p.pnl)}
                </td>
                {(onClose || onJournal) && <td>{actionsFor(p)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function JournalDialog({
  tradeId,
  currentNote,
  onSave,
}: {
  tradeId: string;
  currentNote: string;
  onSave: (note: string) => void;
}) {
  const [note, setNote] = useState(currentNote);
  useEffect(() => setNote(currentNote), [currentNote]);
  return (
    <>
      <DialogTrigger
        className="text-button inline-flex items-center gap-1 border-0 bg-transparent p-0 text-[10px] text-brand-300 hover:text-brand-100"
      >
        {currentNote ? "Edit note" : "Add note"}
      </DialogTrigger>
      <DialogContent className="max-w-115">
        <DialogTitle>{currentNote ? "Edit journal note" : "Add journal note"}</DialogTitle>
        <DialogDescription>
          Keep a private note with this simulated trade.
        </DialogDescription>
        <label className="mt-4 block text-sm font-medium text-zinc-200" htmlFor={`journal-${tradeId}`}>
          Journal note
        </label>
        <Textarea
          id={`journal-${tradeId}`}
          className="mt-2"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="What did you observe?"
          rows={5}
          maxLength={2000}
        />
        <DialogFooter>
          <DialogClose className="inline-flex h-10 items-center justify-center rounded-md border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-medium text-zinc-100 hover:bg-zinc-800">
            Cancel
          </DialogClose>
          <DialogClose
            className="inline-flex h-10 items-center justify-center rounded-md bg-brand-300 px-4 py-2 text-sm font-medium text-zinc-950 hover:bg-brand-200"
            onClick={() => onSave(note)}
          >
            Save note
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </>
  );
}
