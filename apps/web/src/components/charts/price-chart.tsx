"use client";

import { useEffect, useRef } from "react";
import { CandlestickSeries, createChart, CrosshairMode, LineSeries, LineStyle, type IChartApi, type IPriceLine, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import type { MarketCandle } from "@trademind/shared/trademind-types";
import { ema } from "@/lib/charts/ema";

// The main price chart (Overview, Market Analysis): candles with the 20 and 50
// EMAs and the latest closed price, with zoom, pan and a crosshair. The page
// around it loads the candles and shows the hovered candle's details.

/** Line colours, shared with the legends drawn next to the chart so they always match. */
export const PRICE_CHART_COLORS = {
  text: "#8a8f98",
  grid: "rgba(255, 255, 255, 0.05)",
  up: "#36d6b0",
  down: "#f87171",
  ema20: "#d4f94a",
  ema50: "#79a9ff",
  close: "#d4f94a",
};

const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000) as UTCTimestamp;

/** Candles in time order, one per time, as the chart library requires. */
function ordered(candles: MarketCandle[]) {
  const byTime = new Map(candles.map((candle) => [seconds(candle.time), candle]));
  return [...byTime.entries()].sort(([a], [b]) => a - b);
}

export function PriceChart({
  candles,
  lastClose,
  decimals,
  onHover,
  className = "",
}: {
  candles: MarketCandle[];
  lastClose: number;
  decimals: number;
  onHover: (candle: MarketCandle | null) => void;
  className?: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const chart = useRef<{ api: IChartApi; candles: ISeriesApi<"Candlestick">; ema20: ISeriesApi<"Line">; ema50: ISeriesApi<"Line"> } | null>(null);
  const hover = useRef(onHover);
  hover.current = onHover;
  const byTime = useRef(new Map<number, MarketCandle>());
  const closeLine = useRef<IPriceLine | null>(null);

  // Create the chart once.
  useEffect(() => {
    if (!container.current) return;
    const api = createChart(container.current, {
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: PRICE_CHART_COLORS.text, fontFamily: "DM Mono, ui-monospace, monospace", fontSize: 10, attributionLogo: true },
      grid: { vertLines: { color: PRICE_CHART_COLORS.grid }, horzLines: { color: PRICE_CHART_COLORS.grid } },
      rightPriceScale: { borderColor: PRICE_CHART_COLORS.grid, scaleMargins: { top: 0.08, bottom: 0.08 } },
      timeScale: { borderColor: PRICE_CHART_COLORS.grid, timeVisible: true, rightOffset: 4 },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "rgba(255,255,255,0.25)", labelBackgroundColor: "#1d2027" },
        horzLine: { color: "rgba(255,255,255,0.25)", labelBackgroundColor: "#1d2027" },
      },
    });
    const series = {
      api,
      candles: api.addSeries(CandlestickSeries, { upColor: PRICE_CHART_COLORS.up, downColor: PRICE_CHART_COLORS.down, wickUpColor: PRICE_CHART_COLORS.up, wickDownColor: PRICE_CHART_COLORS.down, borderVisible: false, lastValueVisible: false, priceLineVisible: false }),
      ema20: api.addSeries(LineSeries, { color: PRICE_CHART_COLORS.ema20, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }),
      ema50: api.addSeries(LineSeries, { color: PRICE_CHART_COLORS.ema50, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }),
    };
    api.subscribeCrosshairMove((param) => {
      const time = typeof param.time === "number" ? param.time : null;
      hover.current(time === null ? null : byTime.current.get(time) ?? null);
    });
    chart.current = series;
    return () => {
      chart.current = null;
      api.remove();
    };
  }, []);

  // Fill and refresh it whenever the candles change.
  useEffect(() => {
    const current = chart.current;
    if (!current) return;
    const rows = ordered(candles);
    byTime.current = new Map(rows);
    const precision = { type: "price" as const, precision: decimals, minMove: 10 ** -decimals };
    current.candles.applyOptions({ priceFormat: precision });
    current.candles.setData(rows.map(([time, candle]) => ({ time, open: candle.open, high: candle.high, low: candle.low, close: candle.close })));
    const closes = rows.map(([, candle]) => candle.close);
    const line = (values: Array<number | null>) => rows.flatMap(([time], index) => (values[index] === null ? [] : [{ time, value: values[index] as number }]));
    current.ema20.setData(line(ema(closes, 20)));
    current.ema50.setData(line(ema(closes, 50)));
    if (closeLine.current) current.candles.removePriceLine(closeLine.current);
    closeLine.current = current.candles.createPriceLine({ price: lastClose, color: PRICE_CHART_COLORS.close, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "Last close" });
    current.api.timeScale().fitContent();
  }, [candles, lastClose, decimals]);

  return <div ref={container} className={className} role="img" aria-label="Price chart with the 20 and 50 period EMAs and the latest close" />;
}
