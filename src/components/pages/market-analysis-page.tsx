"use client";

import { PanelTitle, CandlestickChartView } from "./shared";
import type { Signal } from "@/lib/trademind-types";

export function MarketAnalysis({
  pair,
  setPair,
  timeframe,
  setTimeframe,
  signal,
}: {
  pair: string;
  setPair: (v: string) => void;
  timeframe: string;
  setTimeframe: (v: string) => void;
  signal: Signal | undefined;
}) {
  return (
    <div className="dashboard-stack">
      <div className="analysis-toolbar panel">
        <div>
          <label className="field-label">INSTRUMENT</label>
          <select
            className="input-control"
            value={pair}
            onChange={(e) => setPair(e.target.value)}
          >
            <option>EUR/USD</option>
            <option>GBP/USD</option>
            <option>USD/JPY</option>
            <option>AUD/USD</option>
          </select>
        </div>
        <div>
          <label className="field-label">TIMEFRAME</label>
          <div className="segmented">
            {["15m", "1H", "4H", "1D"].map((t) => (
              <button
                key={t}
                className={timeframe === t ? "selected" : ""}
                onClick={() => setTimeframe(t)}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="panel analysis-chart">
        <PanelTitle
          title={`${pair} technical analysis`}
          subtitle={`Stored ${timeframe} candles · strategy indicators shown below use ${signal?.timeframe ?? "1H"} data`}
        />
        <CandlestickChartView pair={pair} timeframe={timeframe} />
      </div>
      <div className="three-col-grid">
        <div className="panel analysis-card">
          <PanelTitle
            title="Trend structure"
            subtitle="Calculated from stored hourly candles"
          />
          <div className="analysis-stat">
            <span>EMA 20</span>
            <strong>{signal?.ema20.toFixed(pair.endsWith("JPY") ? 3 : 5) ?? "Unavailable"}</strong>
          </div>
          <div className="analysis-stat">
            <span>EMA 50</span>
            <strong>{signal?.ema50.toFixed(pair.endsWith("JPY") ? 3 : 5) ?? "Unavailable"}</strong>
          </div>
          <div className="analysis-stat">
            <span>Market regime</span>
            <strong>{signal?.regime ?? "Unavailable"}</strong>
          </div>
        </div>
        <div className="panel analysis-card">
          <PanelTitle
            title="Momentum & volatility"
            subtitle="Calculated from stored hourly candles"
          />
          <div className="analysis-stat">
            <span>RSI (14)</span>
            <strong>{signal?.rsi14.toFixed(1) ?? "Unavailable"}</strong>
          </div>
          <div className="analysis-stat">
            <span>ATR (14)</span>
            <strong>{signal?.atr14.toFixed(pair.endsWith("JPY") ? 3 : 5) ?? "Unavailable"}</strong>
          </div>
          <div className="analysis-stat">
            <span>Last closed price</span>
            <strong>{signal?.price.toFixed(pair.endsWith("JPY") ? 3 : 5) ?? "Unavailable"}</strong>
          </div>
        </div>
        <div className="panel analysis-card">
          <PanelTitle
            title="Strategy levels"
            subtitle="Candidate levels are not orders or forecasts"
          />
          <div className="analysis-stat">
            <span>Direction</span>
            <strong className="red">
              {signal?.direction ?? "Unavailable"}
            </strong>
          </div>
          <div className="analysis-stat">
            <span>Candidate stop</span>
            <strong>{signal && signal.direction !== "WAIT" ? signal.stop.toFixed(pair.endsWith("JPY") ? 3 : 5) : "Unavailable"}</strong>
          </div>
          <div className="analysis-stat">
            <span>Candidate target</span>
            <strong className="green">
              {signal && signal.direction !== "WAIT" ? signal.target.toFixed(pair.endsWith("JPY") ? 3 : 5) : "Unavailable"}
            </strong>
          </div>
        </div>
      </div>
      <div className="panel">
        <PanelTitle
          title="London Momentum Pullback evidence"
          subtitle={signal ? `Latest completed signal candle: ${signal.time}` : "No stored hourly signal data is available for this pair"}
        />
        <p>{signal?.note ?? "Ingest stored market candles before evaluating this strategy."}</p>
        <p className="micro-disclaimer">
          These are deterministic technical rules over historical candles, not predictions. No news or higher-timeframe data is evaluated.
        </p>
      </div>
    </div>
  );
}
