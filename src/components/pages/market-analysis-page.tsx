"use client";

import { Check, SlidersHorizontal } from "lucide-react";
import { PanelTitle, CandlestickChartView, demoMarketData, cx } from "./shared";

export function MarketAnalysis({
  pair,
  setPair,
  timeframe,
  setTimeframe,
  notify,
}: {
  pair: string;
  setPair: (v: string) => void;
  timeframe: string;
  setTimeframe: (v: string) => void;
  notify: (v: string) => void;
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
        <button
          className="button secondary-button"
          onClick={() =>
            notify("Technical overlays updated for the demo chart.")
          }
        >
          <SlidersHorizontal size={14} /> Indicators
        </button>
      </div>
      <div className="panel analysis-chart">
        <PanelTitle
          title={`${pair} technical analysis`}
          subtitle={`Historical market data · ${timeframe} timeframe`}
        />
        <CandlestickChartView pair={pair} timeframe={timeframe} />
      </div>
      <div className="three-col-grid">
        <div className="panel analysis-card">
          <PanelTitle
            title="Trend structure"
            subtitle="Illustrative classification · not computed from history"
          />
          <div className="analysis-stat">
            <span>Higher timeframe</span>
            <strong className="green">Bullish</strong>
          </div>
          <div className="analysis-stat">
            <span>Short-term trend</span>
            <strong className="green">Bullish</strong>
          </div>
          <div className="analysis-stat">
            <span>Market structure</span>
            <strong>Higher highs</strong>
          </div>
        </div>
        <div className="panel analysis-card">
          <PanelTitle
            title="Momentum & volatility"
            subtitle="Sample indicators · not calculated from historical candles"
          />
          <div className="analysis-stat">
            <span>RSI (14)</span>
            <strong>61.4</strong>
          </div>
          <div className="analysis-stat">
            <span>ADX (14)</span>
            <strong>27.8</strong>
          </div>
          <div className="analysis-stat">
            <span>ATR (14)</span>
            <strong>0.00124</strong>
          </div>
        </div>
        <div className="panel analysis-card">
          <PanelTitle title="Key price levels" />
          <div className="analysis-stat">
            <span>Resistance</span>
            <strong className="red">
              {(demoMarketData[pair] ?? demoMarketData["EUR/USD"]).resistance}
            </strong>
          </div>
          <div className="analysis-stat">
            <span>Current price</span>
            <strong>
              {(demoMarketData[pair] ?? demoMarketData["EUR/USD"]).current}
            </strong>
          </div>
          <div className="analysis-stat">
            <span>Support</span>
            <strong className="green">
              {(demoMarketData[pair] ?? demoMarketData["EUR/USD"]).support}
            </strong>
          </div>
        </div>
      </div>
      <div className="panel">
        <PanelTitle
          title="Analysis breakdown"
          subtitle="Observations are illustrative and require live-data validation"
        />
        <div className="breakdown-list">
          {[
            [
              "Technical indicators",
              "EMA 20 is above EMA 50; momentum remains positive.",
            ],
            ["Price action", "Price is holding above the recent support zone."],
            [
              "Cross-timeframe alignment",
              "Higher timeframes currently agree with the bullish bias.",
            ],
            [
              "Market regime",
              "The example model classifies conditions as trending.",
            ],
            [
              "Event risk",
              "Check a trusted economic calendar before any real decision.",
            ],
            [
              "Human strategy",
              "4 of 5 configured conditions pass; confirmation remains outstanding.",
            ],
          ].map(([a, b], i) => (
            <div className="breakdown-item" key={a}>
              <span className="breakdown-number">0{i + 1}</span>
              <div>
                <strong>{a}</strong>
                <p>{b}</p>
              </div>
              <span className={cx("status-chip", i === 5 ? "amber" : "green")}>
                {i === 5 ? "Pending" : "Demo observation"}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
