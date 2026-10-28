"use client";

import { Activity, ChevronRight, Clock3, Database, Filter, Search, ShieldCheck, TrendingDown } from "lucide-react";
import { MetricCard, PanelTitle, cx } from "./shared";
import type { Signal } from "@trademind/shared/trademind-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function SignalsPage({
  signals,
  filter,
  setFilter,
  search,
  setSearch,
  onSelect,
  loading,
  error,
}: {
  signals: Signal[];
  filter: string;
  setFilter: (v: string) => void;
  search: string;
  setSearch: (v: string) => void;
  onSelect: (v: Signal) => void;
  loading: boolean;
  error: string | null;
}) {
  const planLabel = (signal: Signal) => {
    if (signal.direction === "WAIT") {
      if (signal.dailyTrend === "Neutral") return "NO QUALIFIED DIRECTIONAL SETUP";
      if (signal.pullbackDetected === "Not evaluated") {
        return `${signal.dailyTrend.toUpperCase()} BIAS · PULLBACK DATA UNAVAILABLE`;
      }
      if (signal.pullbackDetected === "Not detected") {
        return `${signal.dailyTrend.toUpperCase()} BIAS · PULLBACK NOT CONFIRMED`;
      }
      return `${signal.dailyTrend.toUpperCase()} BIAS · SETUP NOT QUALIFIED`;
    }
    if (signal.entryStatus === "READY") return `${signal.direction} SETUP · ENTRY CONFIRMED`;
    if (signal.entryStatus === "STALE") return `${signal.direction} SETUP · ENTRY DATA STALE`;
    if (signal.entryStatus === "MONITORING") return `${signal.direction} SETUP · WAITING FOR ZONE`;
    if (signal.entryStatus === "UPCOMING") return `${signal.direction} SETUP · ENTRY WINDOW UPCOMING`;
    if (signal.entryStatus === "MISSED") return `${signal.direction} SETUP · ENTRY MISSED`;
    if (signal.entryStatus === "INVALIDATED") return `${signal.direction} SETUP · INVALIDATED`;
    if (signal.entryStatus === "EXPIRED") return `${signal.direction} SETUP · PLAN EXPIRED`;
    return `${signal.direction} DIRECTIONAL SETUP · ENTRY NOT CONFIRMED`;
  };

  return (
    <div className="dashboard-stack">
      <div className="metrics-grid compact-metrics">
        <MetricCard
          label="Pairs analysed"
          value={String(signals.length).padStart(2, "0")}
          icon={Activity}
          foot="With sufficient stored hourly history"
          tone="blue"
        />
        <MetricCard
          label="Waiting for entry"
          value={String(signals.filter((signal) => signal.entryStatus === "MONITORING" || signal.entryStatus === "UPCOMING").length).padStart(2, "0")}
          icon={Clock3}
          foot="Fresh monitor data; entry not yet confirmed"
          tone="amber"
        />
        <MetricCard
          label="Actionable candidates"
          value={String(signals.filter((signal) => signal.entryStatus === "READY").length).padStart(2, "0")}
          icon={ShieldCheck}
          foot="Price confirmed inside a live entry zone"
          tone="green"
        />
        <MetricCard
          label="Hourly candles used"
          value={signals.reduce((total, signal) => total + signal.candleCount, 0).toLocaleString()}
          icon={Database}
          foot="Across pairs with sufficient stored history"
          tone="purple"
        />
      </div>
      <section className="panel">
        <PanelTitle
          title="Signal candidates"
          subtitle="Directional setups, entry freshness, and measured rule evidence. Rule scores are checklist totals, not win probabilities."
        />
        <div className="filters-row">
          <div className="search-field">
            <Search size={15} />
            <Input
              id="global-search"
              className="h-[34px] border-0 bg-transparent px-0 py-0 text-[10px] shadow-none"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search pair or market regime"
            />
          </div>
          <div className="filter-pills">
            {["ALL", "BUY", "SELL", "WAIT"].map((v) => (
              <Button
                variant="ghost"
                size="sm"
                key={v}
                className={`h-auto rounded-sm px-[9px] py-[6px] text-[9px] ${filter === v ? "selected bg-slate-800 text-cyan-300" : "text-slate-400"}`}
                aria-pressed={filter === v}
                onClick={() => setFilter(v)}
              >
                {v}
              </Button>
            ))}
          </div>
          <Button
            variant="secondary"
            className="button secondary-button h-auto px-[12px] py-[9px] text-[11px]"
            onClick={() => {
              setSearch("");
              setFilter("ALL");
            }}
          >
            <Filter size={14} /> Reset
          </Button>
        </div>
        <div className="signal-cards">
          {signals.map((s) => (
            <Button
              variant="ghost"
              className="signal-card h-auto w-full flex-col items-stretch whitespace-normal border border-slate-800 bg-gradient-to-br from-slate-900/90 to-slate-950/90 p-[14px] text-left hover:border-slate-600 hover:bg-slate-900/90"
              key={s.pair}
              onClick={() => onSelect(s)}
            >
              <div className="signal-card-top">
                <span
                  className={cx("direction-pill", s.direction.toLowerCase())}
                >
                  {s.direction === "WAIT" ? "WAIT" : `${s.direction} SETUP`}
                </span>
                <span className={`confidence-badge ${s.ruleGrade.toLowerCase()}`}>
                  {s.ruleGrade} · {s.ruleScore}/100
                </span>
              </div>
              <div className="signal-card-pair">
                {s.pair}
                <span>{s.timeframe}</span>
              </div>
              {s.entryStatus && (
                <div className="signal-card-facts">
                  <span>{planLabel(s)}</span>
                  {s.validUntil && <span>Valid until {new Intl.DateTimeFormat("en-NG", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(s.validUntil))} WAT</span>}
                </div>
              )}
              {!s.entryStatus && (
                <div className="signal-card-facts"><span>{planLabel(s)}</span></div>
              )}
              <div className="signal-stage-grid">
                <div><span>Trend</span><strong>{s.dailyTrend}</strong></div>
                <div><span>Pullback</span><strong>{s.pullbackDetected}</strong></div>
                <div><span>Entry</span><strong>{s.entryConfirmation}</strong></div>
                <div><span>Risk</span><strong>{s.riskValidation}</strong></div>
              </div>
              <div className="signal-prob-row">
                <div>
                  <strong>{s.ruleScore}/100</strong>
                  <small>Rule score · not probability</small>
                </div>
                <div className="mini-progress">
                  <span style={{ width: `${s.ruleScore}%` }} />
                </div>
              </div>
              <div className="ai-explanation" style={{ margin: "12px 0" }}>
                <div className="ai-explanation-title">
                  <ShieldCheck size={14} /> {s.aiAnalysis?.source === "openai" ? "OPENAI INDEPENDENT REVIEW" : "RULE-BASED FALLBACK"}
                </div>
                <p>{s.aiAnalysis?.summary ?? "No AI verdict is available yet."}</p>
                <small className="muted tiny">{s.aiAnalysis?.verdict ?? "Monitor"} · {s.aiAnalysis?.suggestedAction ?? "Monitor"}</small>
                {s.aiAnalysis?.source === "openai" && (
                  <small className="muted tiny">
                    Model assessment {s.aiAnalysis.confidenceScore}/100 · qualitative, not a probability
                  </small>
                )}
              </div>
              <div className="signal-card-facts">
                <span>{s.regime}</span>
                <span>
                  {s.passed}/{s.total} rules passed
                </span>
                <span>EMA20 {s.ema20.toFixed(s.pair.endsWith("JPY") ? 3 : 5)}</span>
              </div>
              <div className="signal-card-footer">
                Review signal <ChevronRight size={14} />
              </div>
            </Button>
          ))}
        </div>
        {loading && <div className="empty-state"><Activity size={24} /><strong>Loading stored candle data</strong><span>Calculating technical indicators.</span></div>}
        {!loading && error && (
          <div role="alert" className="notice-box">
            <TrendingDown size={17} />
            <p>
              <strong>{signals.length > 0 ? "Partial market-data results" : "Market-data unavailable"}</strong>
              <br />
              {error}
            </p>
          </div>
        )}
        {!loading && !error && signals.length === 0 && (
          <div className="empty-state">
            <Search size={24} />
            <strong>No stored candles available</strong>
            <span>Load at least 51 hourly candles per pair to calculate rule evidence.</span>
          </div>
        )}
      </section>
      <p className="micro-disclaimer">
        Technical indicators describe historical prices. They are not predictions or verified probabilities.
      </p>
    </div>
  );
}
