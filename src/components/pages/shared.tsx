"use client";

import { useEffect, useMemo, useState } from "react";
import type { ElementType, ReactNode } from "react";
import type { MarketCandle, MarketDataResponse, Position, Signal } from "@/lib/trademind-types";
import { AlertTriangle, ChevronRight, Clock3, RotateCcw, TrendingDown, TrendingUp } from "lucide-react";

export const equityData = [
  { day: "01", value: 10000 },
  { day: "03", value: 10042 },
  { day: "05", value: 10018 },
  { day: "07", value: 10085 },
  { day: "09", value: 10064 },
  { day: "11", value: 10120 },
  { day: "13", value: 10106 },
  { day: "15", value: 10174 },
  { day: "17", value: 10152 },
  { day: "19", value: 10204 },
  { day: "21", value: 10188 },
  { day: "23", value: 10246 },
  { day: "25", value: 10220 },
  { day: "27", value: 10282 },
  { day: "29", value: 10264 },
];

export const candles = [
  [54, 210, 230, 188, 204],
  [82, 204, 221, 180, 188],
  [110, 188, 204, 163, 174],
  [138, 174, 194, 154, 187],
  [166, 187, 206, 168, 196],
  [194, 196, 218, 184, 205],
  [222, 205, 214, 174, 181],
  [250, 181, 190, 151, 160],
  [278, 160, 182, 144, 173],
  [306, 173, 192, 157, 165],
  [334, 165, 171, 134, 145],
  [362, 145, 165, 128, 154],
  [390, 154, 178, 147, 169],
  [418, 169, 177, 139, 146],
  [446, 146, 159, 126, 133],
  [474, 133, 149, 116, 143],
  [502, 143, 162, 135, 155],
  [530, 155, 161, 124, 132],
  [558, 132, 146, 110, 119],
  [586, 119, 138, 105, 130],
  [614, 130, 148, 120, 141],
  [642, 141, 150, 119, 128],
  [670, 128, 139, 99, 108],
  [698, 108, 124, 94, 117],
  [726, 117, 132, 105, 126],
  [754, 126, 140, 111, 120],
];

export const demoMarketData: Record<
  string,
  { current: string; resistance: string; support: string }
> = {
  "EUR/USD": {
    current: "1.08426",
    resistance: "1.08650",
    support: "1.08200",
  },
  "GBP/USD": {
    current: "1.27120",
    resistance: "1.27400",
    support: "1.26800",
  },
  "USD/JPY": {
    current: "149.820",
    resistance: "150.200",
    support: "149.400",
  },
  "AUD/USD": {
    current: "0.66142",
    resistance: "0.66400",
    support: "0.65900",
  },
};

export const demoPairDetails: Record<string, { label: string; symbol: string }> = {
  "EUR/USD": { label: "Euro / US Dollar", symbol: "€" },
  "GBP/USD": { label: "British Pound / US Dollar", symbol: "£" },
  "USD/JPY": { label: "US Dollar / Japanese Yen", symbol: "¥" },
  "AUD/USD": { label: "Australian Dollar / US Dollar", symbol: "A$" },
};

export function formatPrice(pair: string, value: number) {
  return value.toFixed(pair.endsWith("JPY") ? 3 : 5);
}

export function getDemoOrderDefaults(pair: string, side: "BUY" | "SELL") {
  const market = demoMarketData[pair] ?? demoMarketData["EUR/USD"];
  const entry = Number(market.current);
  const stopDistance =
    pair === "USD/JPY"
      ? 0.3
      : pair === "GBP/USD"
        ? 0.0025
        : pair === "AUD/USD"
          ? 0.0015
          : 0.002;
  const targetDistance =
    pair === "USD/JPY"
      ? 0.6
      : pair === "GBP/USD"
        ? 0.005
        : pair === "AUD/USD"
          ? 0.003
          : 0.004;
  const stop = entry + (side === "BUY" ? -stopDistance : stopDistance);
  const target = entry + (side === "BUY" ? targetDistance : -targetDistance);

  return {
    entry: formatPrice(pair, entry),
    stop: formatPrice(pair, stop),
    target: formatPrice(pair, target),
  };
}

export function estimateFxRiskUsd(
  pair: string,
  entry: number,
  level: number,
  lots: number,
) {
  const valueInQuoteCurrency = Math.abs(entry - level) * lots * 100000;
  // EUR/USD, GBP/USD and AUD/USD have USD as the quote currency.
  // USD/JPY risk is converted approximately from JPY to USD at the entry rate.
  return pair === "USD/JPY"
    ? valueInQuoteCurrency / entry
    : valueInQuoteCurrency;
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
    const controller = new AbortController();

    async function loadMarketData() {
      setLoading(true);
      setError(null);
      setHoveredCandle(null);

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

        const result = await response.json();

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
            [
              candle.open,
              candle.high,
              candle.low,
              candle.close,
            ].every(Number.isFinite) &&
            candle.high >= candle.low &&
            candle.high >= candle.open &&
            candle.high >= candle.close &&
            candle.low <= candle.open &&
            candle.low <= candle.close &&
            typeof candle.time === "string",
        );

        if (
          !validCandles ||
          !Number.isFinite(result.current)
        ) {
          throw new Error(
            "The provider returned invalid candle values.",
          );
        }

        setData({
          ...result,
          candles: [...candles].sort(
            (a, b) => a.time.localeCompare(b.time),
          ),
        });
      } catch (err) {
        if (
          err instanceof Error &&
          err.name === "AbortError"
        ) {
          return;
        }

        setError(
          err instanceof Error
            ? err.message
            : "An unexpected market data error occurred.",
        );

        setData(null);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadMarketData();

    return () => controller.abort();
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
      currentY: y(data.current),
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

  if (loading && !data) {
    return (
      <div className="candle-chart flex min-h-[310px] items-center justify-center">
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
      <div className="candle-chart flex min-h-[310px] flex-col items-center justify-center gap-3 p-6">
        <AlertTriangle
          size={24}
          className="text-amber-400"
        />

        <p className="text-center text-sm text-slate-300">
          {error ?? "Market data is currently unavailable."}
        </p>

        <button
          type="button"
          className="button secondary-button"
          onClick={() => setRetry((value) => value + 1)}
        >
          <RotateCcw size={14} />
          Retry
        </button>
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
        TRADEMIND <span>AI</span>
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

        {/* Current market price line */}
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

        {/* Current market price label */}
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
          {formatPrice(data.current)}
        </text>
      </svg>

      {/* Chart footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-3 text-xs text-slate-400">
        <span>
          {activeCandle
            ? "Selected candle close: "
            : "Latest candle close: "}

          <strong className="text-slate-200">
            {formatPrice(
              activeCandle?.close ?? data.current,
            )}
          </strong>
        </span>

        <span>
          {chart.candles[0]?.time} –{" "}
          {chart.candles[chart.candles.length - 1]?.time}
        </span>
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
    <button className="signal-row" onClick={onClick}>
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
        <strong>{signal.probability}%</strong>
        <span>model est.</span>
      </div>
      <ChevronRight size={15} className="signal-chevron" />
    </button>
  );
}

export function PositionsTable({ positions }: { positions: Position[] }) {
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
          </tr>
        </thead>
        <tbody>
          {positions.map((p, i) => (
            <tr key={`${p.pair}-${i}`}>
              <td>
                <strong className="table-pair">{p.pair}</strong>
                <small>Forex · Demo</small>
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
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
