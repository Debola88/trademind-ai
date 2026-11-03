"use client";

import { BRAND_NAME } from "@trademind/shared/brand";
import { useEffect, useMemo, useState } from "react";
import type { ElementType, ReactNode } from "react";
import type { MarketCandle, MarketDataResponse, Position, Signal } from "@trademind/shared/trademind-types";
import { calculatePaperTradePnl } from "@trademind/shared/paper-trade-math";
import { AlertTriangle, ChevronRight, Clock3, RotateCcw, TrendingDown, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

export const pairDetails: Record<string, { label: string; symbol: string }> = {
  "EUR/USD": { label: "Euro / US Dollar", symbol: "€" },
  "GBP/USD": { label: "British Pound / US Dollar", symbol: "£" },
  "USD/JPY": { label: "US Dollar / Japanese Yen", symbol: "¥" },
  "AUD/USD": { label: "Australian Dollar / US Dollar", symbol: "A$" },
};

export function formatPrice(pair: string, value: number) {
  return value.toFixed(pair.endsWith("JPY") ? 3 : 5);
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
              `Market data request failed with HTTP ${response.status}. Check the Vercel function logs and API deployment.`,
            );
          }
          throw new Error("Market data endpoint returned an invalid response.");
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
              "Market data request timed out. Check Vercel function logs and DATABASE_URL/database connectivity, then retry.",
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

  const chart = useMemo(() => {
    if (!data?.candles.length) {
      return null;
    }

    const candles = data.candles;
    const width = 770;
    const height = 280;
    const topPadding = 24;
    const bottomPadding = 18;

    const highest = Math.max(
      ...candles.map((candle) => candle.high),
    );

    const lowest = Math.min(
      ...candles.map((candle) => candle.low),
    );

    const rawRange = highest - lowest;

    const range =
      rawRange || Math.abs(highest) * 0.0001 || 1;

    const min = lowest - range * 0.06;
    const max = highest + range * 0.06;
    const paddedRange = max - min;

    const y = (price: number) =>
      topPadding +
      ((max - price) / paddedRange) *
        (height - topPadding - bottomPadding);

    const slotWidth = width / candles.length;

    return {
      candles,
      width,
      height,
      highest,
      lowest,
      y,
      slotWidth,
      bodyWidth: Math.max(
        2,
        Math.min(9, slotWidth * 0.62),
      ),
      currentY: y(data.storedPrice),
    };
  }, [data]);

  const digits = pair.endsWith("JPY") ? 3 : 5;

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

    return parsed.toLocaleString(undefined, {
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
        <p className="text-sm text-slate-400">
          <span className="mr-2 inline-block animate-pulse">
            ●
          </span>
          Loading {pair} market candles...
        </p>
      </div>
    );
  }

  if (error || !chart || !data) {
    return (
      <div className="candle-chart flex min-h-77.5 flex-col items-center justify-center gap-3 p-6">
        <AlertTriangle
          size={24}
          className="text-amber-400"
        />

        <p className="text-center text-sm text-slate-300">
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
      <div className="chart-watermark">
        {BRAND_NAME.toUpperCase()}
      </div>

      {/* Chart identification */}
      <div className="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-slate-200">
          {pair}
        </span>

        <span className="text-slate-400">
          {timeframe}
        </span>

        <span className="rounded bg-emerald-500/10 px-2 py-1 text-emerald-400">
          {data.source}
        </span>
      </div>

      {/* Hover information tooltip */}
      {activeCandle && (
        <div className="pointer-events-none absolute left-3 top-12 z-20 rounded-lg border border-slate-700 bg-slate-950/95 p-3 text-xs shadow-xl">
          <div className="mb-2 font-medium text-slate-200">
            {formatCandleTime(activeCandle.time)}
          </div>

          <div className="grid grid-cols-2 gap-x-5 gap-y-1.5">
            <span className="text-slate-400">
              Open
            </span>

            <span className="text-right font-mono text-slate-100">
              {formatPrice(activeCandle.open)}
            </span>

            <span className="text-slate-400">
              High
            </span>

            <span className="text-right font-mono text-emerald-400">
              {formatPrice(activeCandle.high)}
            </span>

            <span className="text-slate-400">
              Low
            </span>

            <span className="text-right font-mono text-rose-400">
              {formatPrice(activeCandle.low)}
            </span>

            <span className="text-slate-400">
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

            <span className="text-slate-400">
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

      {/* Interactive candlestick chart */}
      <svg
        viewBox={`0 0 ${chart.width + 50} ${chart.height + 30}`}
        role="img"
        aria-label={`${pair} interactive historical OHLC candlestick chart on ${timeframe}`}
        preserveAspectRatio="none"
        className="block w-full"
      >
        <defs>
          <linearGradient
            id="marketChartBg"
            x1="0"
            y1="0"
            x2="0"
            y2="1"
          >
            <stop
              offset="0%"
              stopColor="#142235"
              stopOpacity=".18"
            />

            <stop
              offset="100%"
              stopColor="#0b1220"
              stopOpacity=".02"
            />
          </linearGradient>
        </defs>

        <rect
          x="0"
          y="0"
          width={chart.width}
          height={chart.height}
          fill="url(#marketChartBg)"
        />

        {/* Price grid and labels */}
        {[0, 1, 2, 3, 4].map((step) => {
          const gridY = 24 + (step / 4) * 238;

          const price =
            chart.highest -
            (step / 4) *
              (chart.highest - chart.lowest);

          return (
            <g key={step}>
              <line
                x1="0"
                x2={chart.width}
                y1={gridY}
                y2={gridY}
                stroke="#1e2d40"
                strokeDasharray="3 5"
              />

              <text
                x={chart.width + 5}
                y={gridY + 4}
                fill="#94a3b8"
                fontSize="10"
              >
                {formatPrice(price)}
              </text>
            </g>
          );
        })}

        {/* Candles with hover targets */}
        {chart.candles.map((candle, index) => {
          const x =
            index * chart.slotWidth +
            chart.slotWidth / 2;

          const openY = chart.y(candle.open);
          const closeY = chart.y(candle.close);
          const highY = chart.y(candle.high);
          const lowY = chart.y(candle.low);

          const bullish = candle.close >= candle.open;

          const color = bullish
            ? "#36d6b0"
            : "#f87171";

          const isActive =
            activeCandle?.time === candle.time;

          return (
            <g
              key={`${candle.time}-${index}`}
              onMouseEnter={() =>
                setHoveredCandle(candle)
              }
              style={{ cursor: "crosshair" }}
            >
              {/* Wide invisible hit area for easier hovering */}
              <rect
                x={index * chart.slotWidth}
                y="0"
                width={chart.slotWidth}
                height={chart.height}
                fill={
                  isActive
                    ? "rgba(148, 163, 184, 0.08)"
                    : "transparent"
                }
              />

              {/* Candle wick */}
              <line
                x1={x}
                x2={x}
                y1={highY}
                y2={lowY}
                stroke={color}
                strokeWidth={isActive ? 2 : 1.2}
                pointerEvents="none"
              />

              {/* Candle body */}
              <rect
                x={x - chart.bodyWidth / 2}
                y={Math.min(openY, closeY)}
                width={chart.bodyWidth}
                height={Math.max(
                  1.5,
                  Math.abs(closeY - openY),
                )}
                rx="0.7"
                fill={color}
                stroke={isActive ? "#ffffff" : color}
                strokeWidth={isActive ? 1 : 0}
                pointerEvents="none"
              />
            </g>
          );
        })}

        {/* Selected candle price line */}
        {activeCandle && (
          <line
            x1="0"
            x2={chart.width}
            y1={chart.y(activeCandle.close)}
            y2={chart.y(activeCandle.close)}
            stroke={
              activeCandle.close >= activeCandle.open
                ? "#36d6b0"
                : "#f87171"
            }
            strokeDasharray="4 4"
            strokeWidth="1.3"
            pointerEvents="none"
          />
        )}

        {/* Latest stored candle close, not a live quote */}
        <line
          x1="0"
          x2={chart.width}
          y1={chart.currentY}
          y2={chart.currentY}
          stroke="#60a5fa"
          strokeDasharray="4 4"
          strokeWidth="1.2"
          pointerEvents="none"
        />

        {/* Stored candle close label */}
        <rect
          x={chart.width - 72}
          y={chart.currentY - 10}
          width="72"
          height="19"
          rx="3"
          fill="#2563eb"
          pointerEvents="none"
        />

        <text
          x={chart.width - 36}
          y={chart.currentY + 3}
          fill="#ffffff"
          fontSize="10"
          textAnchor="middle"
          pointerEvents="none"
        >
          {formatPrice(data.storedPrice)}
        </text>
      </svg>

      {/* Chart footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-3 text-xs text-slate-400">
        <span>
          {activeCandle
            ? "Selected candle close: "
            : "Latest stored candle close: "}

          <strong className="text-slate-200">
            {formatPrice(
              activeCandle?.close ?? data.storedPrice,
            )}
          </strong>
        </span>

        <span>
          {chart.candles[0]?.time} –{" "}
          {chart.candles[chart.candles.length - 1]?.time}
        </span>
      </div>

      <div
        className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-800 px-3 py-2 text-[10px] text-slate-400"
        role="status"
      >
        <strong className={data.freshness.status === "FRESH" ? "text-emerald-400" : "text-red-400"}>
          {data.freshness.status === "FRESH" ? "STORED DATA FRESH" : "DATA STALE"}
        </strong>
        <span>Last successful DB sync: {formatWatTime(data.fetchedAt)}</span>
        <span>
          Latest {timeframe} candle: {formatWatTime(data.latestCandleAt)}
        </span>
        <span>
          Latest completed {timeframe} close:{" "}
          {formatWatTime(data.latestClosedCandleCloseAt)}
        </span>
        <span>{data.freshness.reason}</span>
        <strong className="text-slate-300">Stored close is not a live quote.</strong>
      </div>

      {loading && (
        <p className="px-3 pb-2 text-xs text-slate-400">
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
      className="signal-row h-auto justify-start whitespace-normal rounded-none border-0 px-0 py-3 text-left text-slate-100"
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
  return (
    <div className="table-wrap">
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
                <small>{p.status === "OPEN" ? "Open paper trade" : `Closed · ${p.closedAt ? new Date(p.closedAt).toLocaleString() : ""}`}</small>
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
              {(onClose || onJournal) && (
                <td>
                  {onJournal && (
                    <Dialog>
                      <JournalDialog
                        tradeId={p.id}
                        currentNote={p.journal}
                        onSave={(journal) => onJournal(p.id, journal)}
                      />
                    </Dialog>
                  )}
                  {onClose && p.status === "OPEN" && (
                    <Button variant="ghost" size="sm" className="text-button red h-auto p-0 text-[10px]" onClick={() => onClose(p.id)}>
                      Close
                    </Button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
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
        className="text-button inline-flex items-center gap-1 border-0 bg-transparent p-0 text-[10px] text-cyan-300 hover:text-cyan-100"
      >
        {currentNote ? "Edit note" : "Add note"}
      </DialogTrigger>
      <DialogContent className="max-w-115">
        <DialogTitle>{currentNote ? "Edit journal note" : "Add journal note"}</DialogTitle>
        <DialogDescription>
          Keep a private note with this simulated trade.
        </DialogDescription>
        <label className="mt-4 block text-sm font-medium text-slate-200" htmlFor={`journal-${tradeId}`}>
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
          <DialogClose className="inline-flex h-10 items-center justify-center rounded-md border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-medium text-slate-100 hover:bg-slate-800">
            Cancel
          </DialogClose>
          <DialogClose
            className="inline-flex h-10 items-center justify-center rounded-md bg-cyan-300 px-4 py-2 text-sm font-medium text-slate-950 hover:bg-cyan-200"
            onClick={() => onSave(note)}
          >
            Save note
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </>
  );
}
