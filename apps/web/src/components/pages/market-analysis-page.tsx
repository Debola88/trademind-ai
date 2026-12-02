"use client";

import { PanelTitle, CandlestickChartView } from "./shared";
import type { Signal } from "@trademind/shared/trademind-types";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function MarketAnalysis({
  markets,
  pair,
  setPair,
  timeframe,
  setTimeframe,
  signal,
}: {
  /** Markets the official strategy has signals for; the four original pairs until they load. */
  markets: string[];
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
          <Select
            value={pair}
            onValueChange={setPair}
          >
            <SelectTrigger className="input-control"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(markets.length ? markets : ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"]).map((symbol) => (
                <SelectItem key={symbol} value={symbol}>{symbol}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <label className="field-label">TIMEFRAME</label>
          <div className="segmented">
            {["15m", "1H", "4H", "1D"].map((t) => (
              <Button
                variant="ghost"
                size="sm"
                key={t}
                className={timeframe === t ? "selected" : ""}
                aria-pressed={timeframe === t}
                onClick={() => setTimeframe(t)}
              >
                {t}
              </Button>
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
            subtitle="Daily bias and hourly EMA structure from stored candles"
          />
          <div className="analysis-stat">
            <span>Daily trend</span>
            <strong>{signal?.dailyTrend ?? "Neutral"}</strong>
          </div>
          <div className="analysis-stat">
            <span>EMA 20</span>
            <strong>{signal?.ema20.toFixed(pair.endsWith("JPY") ? 3 : 5) ?? "Unavailable"}</strong>
          </div>
          <div className="analysis-stat">
            <span>EMA 50</span>
            <strong>{signal?.ema50.toFixed(pair.endsWith("JPY") ? 3 : 5) ?? "Unavailable"}</strong>
          </div>
        </div>
        <div className="panel analysis-card">
          <PanelTitle
            title="Momentum & volatility"
            subtitle="Calculated from stored hourly candles"
          />
          <div className="analysis-stat">
            <span>Pullback</span>
            <strong>{signal?.pullbackDetected ?? "Not detected"}</strong>
          </div>
          <div className="analysis-stat">
            <span>RSI (14)</span>
            <strong>{signal?.rsi14.toFixed(1) ?? "Unavailable"}</strong>
          </div>
          <div className="analysis-stat">
            <span>ATR (14)</span>
            <strong>{signal?.atr14.toFixed(pair.endsWith("JPY") ? 3 : 5) ?? "Unavailable"}</strong>
          </div>
        </div>
        <div className="panel analysis-card">
          <PanelTitle
            title="Strategy levels"
            subtitle="Candidate levels are not orders or forecasts"
          />
          <div className="analysis-stat">
            <span>Entry confirmation</span>
            <strong>{signal?.entryConfirmation ?? "Waiting"}</strong>
          </div>
          <div className="analysis-stat">
            <span>Risk validation</span>
            <strong>{signal?.riskValidation ?? "Failed"}</strong>
          </div>
          <div className="analysis-stat">
            <span>Setup grade</span>
            <strong>{signal ? `${signal.ruleGrade} · outcomes not yet measured` : "—"}</strong>
          </div>
          <div className="analysis-stat">
            <span>Final decision</span>
            <strong>{signal?.finalDecision ?? "WAIT"}</strong>
          </div>
        </div>
      </div>
      <div className="panel">
        <PanelTitle
          title="Daily trend + H1 pullback evidence"
          subtitle={signal ? `Latest completed signal candle: ${signal.time}` : "No stored hourly signal data is available for this pair"}
        />
        <p>{signal?.note ?? "Ingest stored market candles before evaluating this strategy."}</p>
        <p className="micro-disclaimer">
          These are deterministic rules over stored daily and hourly candles, not predictions. A directional setup is not an entry confirmation; fresh 15-minute monitoring data must confirm the planned zone. No news data is evaluated.
        </p>
      </div>
    </div>
  );
}
