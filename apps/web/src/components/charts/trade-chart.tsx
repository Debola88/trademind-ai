"use client";

import { useEffect, useRef, useState } from "react";
import { CandlestickSeries, createChart, createSeriesMarkers, LineStyle, type UTCTimestamp } from "lightweight-charts";
import { apiCall } from "@/lib/client/http";
import { tradeWindow, type ChartTimeframe } from "@/lib/charts/trade-window";

type Candle = { time: string; open: number; high: number; low: number; close: number };

export type ChartTrade = {
  symbol: string;
  direction: "long" | "short";
  entry: { time: string; price: number };
  exit: { time: string; price: number } | null;
  stop: number;
  target: number | null;
  /** Price decimals for this market. */
  decimals: number;
};

const COLORS = {
  text: "#94a3b8",
  grid: "rgba(51, 65, 85, 0.35)",
  up: "#34d399",
  down: "#fb7185",
  entry: "#67e8f9",
  stop: "#fb7185",
  target: "#34d399",
  exit: "#fbbf24",
};

const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000) as UTCTimestamp;

/** The candle a moment falls in, so markers sit on a real bar. */
function barAt(candles: Candle[], iso: string): UTCTimestamp | null {
  const at = Date.parse(iso);
  let match: Candle | null = null;
  for (const candle of candles) {
    if (Date.parse(candle.time) <= at) match = candle;
    else break;
  }
  return match ? seconds(match.time) : null;
}

/**
 * The candles around one trade, with its entry, stop, target and exit drawn
 * on them. Every level is labelled on the price axis, so colour is never the
 * only way to tell them apart.
 */
export function TradeChart({ trade, timeframe }: { trade: ChartTrade; timeframe: ChartTimeframe }) {
  const container = useRef<HTMLDivElement>(null);
  const [candles, setCandles] = useState<Candle[] | null>(null);
  const [error, setError] = useState("");
  const range = tradeWindow(trade.entry.time, trade.exit?.time ?? null, timeframe);
  const query = new URLSearchParams({ symbol: trade.symbol, timeframe: range.timeframe, from: range.from.toISOString(), to: range.to.toISOString() }).toString();

  useEffect(() => {
    let live = true;
    apiCall<{ candles: Candle[] }>(`/api/market/window?${query}`).then(
      (result) => live && setCandles(result.candles),
      (cause) => live && setError(cause instanceof Error ? cause.message : "The chart could not be loaded."),
    );
    return () => {
      live = false;
    };
  }, [query]);

  // Parents rebuild the trade object on every render; redraw only when its values change.
  const tradeKey = JSON.stringify(trade);

  useEffect(() => {
    if (!container.current || !candles || candles.length === 0) return;
    const minMove = 10 ** -trade.decimals;
    const chart = createChart(container.current, {
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: COLORS.text, fontFamily: "var(--font-mono, monospace)", fontSize: 10 },
      grid: { vertLines: { color: COLORS.grid }, horzLines: { color: COLORS.grid } },
      rightPriceScale: { borderColor: COLORS.grid },
      timeScale: { borderColor: COLORS.grid, timeVisible: range.timeframe !== "1day" },
      crosshair: { horzLine: { labelBackgroundColor: "#1e293b" }, vertLine: { labelBackgroundColor: "#1e293b" } },
    });
    const series = chart.addSeries(CandlestickSeries, {
      upColor: COLORS.up,
      downColor: COLORS.down,
      borderVisible: false,
      wickUpColor: COLORS.up,
      wickDownColor: COLORS.down,
      priceFormat: { type: "price", precision: trade.decimals, minMove },
    });
    series.setData(candles.map((candle) => ({ time: seconds(candle.time), open: candle.open, high: candle.high, low: candle.low, close: candle.close })));

    const level = (price: number, color: string, title: string, style = LineStyle.Dashed) =>
      series.createPriceLine({ price, color, title, lineWidth: 1, lineStyle: style, axisLabelVisible: true });
    level(trade.entry.price, COLORS.entry, "Entry", LineStyle.Solid);
    level(trade.stop, COLORS.stop, "Stop");
    if (trade.target !== null) level(trade.target, COLORS.target, "Target");
    if (trade.exit) level(trade.exit.price, COLORS.exit, "Exit", LineStyle.Dotted);

    const long = trade.direction === "long";
    const entryBar = barAt(candles, trade.entry.time);
    const exitBar = trade.exit ? barAt(candles, trade.exit.time) : null;
    createSeriesMarkers(series, [
      ...(entryBar ? [{ time: entryBar, position: long ? ("belowBar" as const) : ("aboveBar" as const), shape: long ? ("arrowUp" as const) : ("arrowDown" as const), color: COLORS.entry, text: long ? "Buy" : "Sell" }] : []),
      ...(exitBar ? [{ time: exitBar, position: long ? ("aboveBar" as const) : ("belowBar" as const), shape: "circle" as const, color: COLORS.exit, text: "Exit" }] : []),
    ]);
    chart.timeScale().fitContent();
    return () => chart.remove();
    // tradeKey stands in for trade, whose values the effect reads.
  }, [candles, tradeKey, range.timeframe]);

  if (error) return <p className="px-3 py-6 text-center text-[11px] text-rose-300" role="alert">{error}</p>;
  if (!candles) return <div className="h-64 animate-pulse rounded-md bg-zinc-900/60" aria-label="Loading chart" />;
  if (candles.length === 0) return <p className="px-3 py-6 text-center text-[11px] text-zinc-500">No stored candles cover this trade.</p>;
  return (
    <figure className="m-0">
      <div ref={container} className="h-64 w-full" aria-label={`${trade.symbol} candles around this trade, with entry, stop, target and exit marked`} role="img" />
      <figcaption className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-zinc-500">
        <span>{range.timeframe === "1day" ? "Daily" : range.timeframe} candles</span>
        {/* The key reads the same colours as the lines, so the two never drift apart. */}
        <span><span style={{ color: COLORS.entry }}>—</span> entry</span>
        <span><span style={{ color: COLORS.stop }}>- -</span> stop</span>
        {trade.target !== null && <span><span style={{ color: COLORS.target }}>- -</span> target</span>}
        {trade.exit && <span><span style={{ color: COLORS.exit }}>···</span> exit</span>}
      </figcaption>
    </figure>
  );
}
