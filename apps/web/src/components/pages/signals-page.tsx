"use client";

import { useEffect, useState } from "react";
import { Activity, BrainCircuit, ChevronRight, Clock3, Database, Filter, LoaderCircle, Search, ShieldCheck, TrendingDown } from "lucide-react";
import { ASSET_CLASS_LABELS } from "@trademind/shared/instruments/registry";
import { ExperimentalNotice, MetricCard, PanelTitle, cx, priceDigits } from "./shared";
import type { Signal } from "@trademind/shared/trademind-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type SignalEvidence = {
  type: "RULE" | "AI" | "AI_BASELINE";
  group: string;
  trades: number;
  targetHits: number;
  targetRatePct: number | null;
  intervalLowerPct: number | null;
  intervalUpperPct: number | null;
  averageR: number | null;
};

type LiveGoLiveGate = {
  strategyName: string;
  strategyVersion: string;
  notFilledCount: number;
  gate: {
    passed: boolean;
    checks: Array<{ id: string; label: string; passed: boolean; actual: string }>;
  };
};

export function SignalsPage({
  signals,
  filter,
  setFilter,
  search,
  setSearch,
  onSelect,
  onAnalyze,
  analyzingPairs,
  analysisErrors,
  loading,
  error,
}: {
  signals: Signal[];
  filter: string;
  setFilter: (v: string) => void;
  search: string;
  setSearch: (v: string) => void;
  onSelect: (v: Signal) => void;
  onAnalyze: (v: Signal) => void;
  analyzingPairs: Record<string, boolean>;
  analysisErrors: Record<string, string>;
  loading: boolean;
  error: string | null;
}) {
  const [assetClass, setAssetClass] = useState("all");
  // Market types present, in the registry's order (Forex, Commodities, ...).
  const assetClasses = Object.keys(ASSET_CLASS_LABELS).filter((value) => signals.some((signal) => signal.assetClass === value));
  const shown = assetClass === "all" ? signals : signals.filter((signal) => signal.assetClass === assetClass);
  const [evidence, setEvidence] = useState<SignalEvidence[]>([]);
  const [evidenceError, setEvidenceError] = useState<string | null>(null);
  const [liveGate, setLiveGate] = useState<LiveGoLiveGate | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/signals/evidence", { cache: "no-store" })
      .then(async (response) => {
        const payload: unknown = await response.json();
        if (!response.ok || !payload || typeof payload !== "object" || !("groups" in payload) || !Array.isArray(payload.groups)) {
          throw new Error(
            payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
              ? payload.error
              : "Measured forward outcomes are unavailable.",
          );
        }
        if (active) {
          setEvidence(payload.groups as SignalEvidence[]);
          setLiveGate(
            "liveGate" in payload && payload.liveGate && typeof payload.liveGate === "object"
              ? (payload.liveGate as LiveGoLiveGate)
              : null,
          );
        }
      })
      .catch((cause) => {
        if (active) {
          setEvidenceError(
            cause instanceof Error ? cause.message : "Measured forward outcomes are unavailable.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const allSignals = evidence.find(
    (item) => item.type === "RULE" && item.group === "All signals",
  );
  const allAiReviewed = evidence.find(
    (item) => item.type === "AI" && item.group === "All AI-reviewed",
  );

  const formatWat = (timestamp: string | null | undefined) => {
    if (!timestamp || !Number.isFinite(Date.parse(timestamp))) return "Unavailable";
    return `${new Intl.DateTimeFormat("en-NG", {
      timeZone: "Africa/Lagos",
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(timestamp))} WAT`;
  };

  // Closed markets and out-of-date prices are explained in the box below the
  // label, so the label itself always describes the setup.
  const planLabel = (signal: Signal) => {
    if (signal.direction === "WAIT") {
      if (signal.dailyTrend === "Neutral") return "NO QUALIFIED DIRECTIONAL SETUP";
      if (signal.pullbackDetected === "Not evaluated") {
        return `${signal.dailyTrend.toUpperCase()} BIAS · ${signal.strategyName === "Trend Trading" ? "MOMENTUM DATA UNAVAILABLE" : "PULLBACK DATA UNAVAILABLE"}`;
      }
      if (signal.pullbackDetected === "Not detected") {
        return `${signal.dailyTrend.toUpperCase()} BIAS · ${signal.strategyName === "Trend Trading" ? "MOMENTUM NOT CONFIRMED" : "PULLBACK NOT CONFIRMED"}`;
      }
      return `${signal.dailyTrend.toUpperCase()} BIAS · SETUP NOT QUALIFIED`;
    }
    if (signal.entryStatus === "READY") return `${signal.direction} SETUP · RULES MET (EXPERIMENTAL)`;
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
      <ExperimentalNotice />
      <div className="metrics-grid compact-metrics">
        <MetricCard
          label="Markets analysed"
          value={String(signals.length).padStart(2, "0")}
          icon={Activity}
          foot={`${signals.filter((signal) => signal.marketOpen !== false).length} open now`}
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
          label="Rule-qualified setups"
          value={String(signals.filter((signal) => signal.entryStatus === "READY").length).padStart(2, "0")}
          icon={ShieldCheck}
          foot="Rules met in a live entry zone; unproven, not advice"
          tone="green"
        />
        <MetricCard
          label="Entry candles used"
          value={signals.reduce((total, signal) => total + signal.candleCount, 0).toLocaleString()}
          icon={Database}
          foot="Across every market analysed"
          tone="purple"
        />
      </div>
      <section className="panel">
        <PanelTitle
          title="Measured forward evidence"
          subtitle="Resolved signal-log outcomes, with 95% Wilson ranges and average R after modeled trading costs. These are historical observations, not predictions."
        />
        {evidenceError ? (
          <p role="alert" className="micro-disclaimer red">{evidenceError}</p>
        ) : (
          <>
            <div className="signal-card-facts">
              <span>
                All rule signals: {allSignals?.trades ?? 0} resolved trades
                {allSignals?.targetRatePct == null
                  ? ""
                  : `, ${allSignals.targetRatePct}% reached target`}
                {allSignals?.intervalLowerPct == null || allSignals.intervalUpperPct == null
                  ? ""
                  : ` (range ${allSignals.intervalLowerPct}–${allSignals.intervalUpperPct}%)`}
                {allSignals?.averageR == null
                  ? ""
                  : `; average ${allSignals.averageR.toFixed(2)}R after costs`}
                .
              </span>
            </div>
            {liveGate ? (
              <div className="signal-card-facts">
                <strong className={liveGate.gate.passed ? "green" : "red"}>
                  Go-live gate for {liveGate.strategyName} ({liveGate.strategyVersion}):{" "}
                  {liveGate.gate.passed
                    ? "passed. The live record shows a measurable edge so far; this is still not a guarantee."
                    : "not passed. Treat these signals as unproven until every check below passes."}
                </strong>
                {liveGate.gate.checks.map((check) => (
                  <span key={check.id}>
                    {check.passed ? "✓" : "✗"} {check.label}: {check.actual}
                  </span>
                ))}
                {liveGate.notFilledCount > 0 ? (
                  <span>
                    {liveGate.notFilledCount} signal{liveGate.notFilledCount === 1 ? "" : "s"} never reached the entry zone and {liveGate.notFilledCount === 1 ? "is" : "are"} not counted as trades.
                  </span>
                ) : null}
              </div>
            ) : null}
            <div className="signal-card-facts">
              {evidence.filter((item) => item.type === "RULE" && item.group !== "All signals").length === 0 ? (
                <span>No resolved forward trades yet; measured win rates will appear after signals hit a target, hit a stop, or expire.</span>
              ) : evidence.filter((item) => item.type === "RULE" && item.group !== "All signals").map((item) => (
                <span key={`rule-${item.group}`}>
                  Grade {item.group}: {item.trades} trades{item.targetRatePct == null ? "" : `, ${item.targetRatePct}% reached target`}
                  {item.intervalLowerPct != null && item.intervalUpperPct != null
                    ? ` (range ${item.intervalLowerPct}–${item.intervalUpperPct}%)`
                    : ""}
                  {item.averageR == null ? "" : `; average ${item.averageR.toFixed(2)}R after costs`}
                </span>
              ))}
            </div>
            <div className="signal-card-facts mt-3">
              <span className="font-semibold">AI verdicts (explanation-only; compare with same-cohort rule grades)</span>
              <span>
                AI-reviewed baseline: {allAiReviewed?.trades ?? 0} trades
                {allAiReviewed?.targetRatePct == null ? "" : `, ${allAiReviewed.targetRatePct}% reached target`}
                {allAiReviewed?.averageR == null ? "" : `; average ${allAiReviewed.averageR.toFixed(2)}R after costs`}.
              </span>
              {evidence.filter((item) => item.type === "AI_BASELINE").map((item) => (
                <span key={`ai-baseline-${item.group}`}>
                  AI-reviewed rule grade {item.group}: {item.trades} trades{item.targetRatePct == null ? "" : `, ${item.targetRatePct}% reached target`}
                  {item.intervalLowerPct == null || item.intervalUpperPct == null
                    ? ""
                    : ` (range ${item.intervalLowerPct}–${item.intervalUpperPct}%)`}
                  {item.averageR == null ? "" : `; average ${item.averageR.toFixed(2)}R after costs`}
                </span>
              ))}
              {evidence.filter((item) => item.type === "AI" && item.group !== "All AI-reviewed").length === 0 ? (
                <span>No resolved AI-reviewed signals yet.</span>
              ) : evidence.filter((item) => item.type === "AI" && item.group !== "All AI-reviewed").map((item) => (
                <span key={`ai-${item.group}`}>
                  {item.group}: {item.trades} reviewed trades{item.targetRatePct == null ? "" : `, ${item.targetRatePct}% reached target`}
                  {item.intervalLowerPct != null && item.intervalUpperPct != null
                    ? ` (range ${item.intervalLowerPct}–${item.intervalUpperPct}%)`
                    : ""}
                  {item.averageR == null ? "" : `; average ${item.averageR.toFixed(2)}R after costs`}
                </span>
              ))}
            </div>
          </>
        )}
      </section>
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
              className="h-8.5 border-0 bg-transparent px-0 py-0 text-[10px] shadow-none"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search market or regime"
            />
          </div>
          <div className="filter-pills">
            {["ALL", "BUY", "SELL", "WAIT"].map((v) => (
              <Button
                variant="ghost"
                size="sm"
                key={v}
                className={`h-auto rounded-sm px-2.25 py-1.5 text-[9px] ${filter === v ? "selected bg-zinc-800 text-brand-300" : "text-zinc-400"}`}
                aria-pressed={filter === v}
                onClick={() => setFilter(v)}
              >
                {v}
              </Button>
            ))}
          </div>
          <Button
            variant="secondary"
            className="button secondary-button h-auto px-3 py-2.25 text-[11px]"
            onClick={() => {
              setSearch("");
              setFilter("ALL");
            }}
          >
            <Filter size={14} /> Reset
          </Button>
        </div>
        {assetClasses.length > 1 && (
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Market type">
            {["all", ...assetClasses].map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={assetClass === value}
                onClick={() => setAssetClass(value)}
                className={cx(
                  "rounded-full border px-2.5 py-1 text-[11px] transition-colors",
                  assetClass === value ? "border-brand-300/50 bg-brand-300/10 text-brand-200" : "border-zinc-800 text-zinc-400 hover:text-zinc-200",
                )}
              >
                {value === "all" ? "All markets" : ASSET_CLASS_LABELS[value as keyof typeof ASSET_CLASS_LABELS] ?? value}
                <span className="ml-1 font-mono text-zinc-500">{value === "all" ? signals.length : signals.filter((signal) => signal.assetClass === value).length}</span>
              </button>
            ))}
          </div>
        )}
        <div className="signal-cards">
          {shown.map((s) => (
            <article
              className="signal-card w-full border border-zinc-800 bg-linear-to-br from-zinc-900/90 to-zinc-950/90 p-3.5 text-left"
              key={s.pair}
            >
              <div className="signal-card-top">
                <span
                  className={cx("direction-pill", s.direction.toLowerCase())}
                >
                  {s.direction === "WAIT" ? "WAIT" : `${s.direction} SETUP`}
                </span>
                <span className={`confidence-badge ${s.ruleGrade.toLowerCase()}`}>
                  Checklist {s.ruleGrade} · not a quality rating
                </span>
              </div>
              <div className="signal-card-pair">
                {s.pair}
                {s.marketName && s.marketName !== s.pair && <span>{s.marketName}</span>}
              </div>
              <div className="signal-card-facts">
                <span>{s.strategyName}</span>
                <span>{s.checked ?? `Daily trend · ${s.timeframe} entry`}</span>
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
              {s.dataFreshness && (
                <div className="signal-data-status" role="status">
                  <strong className={s.dataFreshness.status === "FRESH" ? "green" : s.marketOpen === false ? "text-zinc-400" : "red"}>
                    {s.dataFreshness.status === "FRESH" ? "PRICES UP TO DATE" : s.marketOpen === false ? "MARKET CLOSED" : "PRICES OUT OF DATE — NO NEW TRADE"}
                  </strong>
                  <span>{s.dataFreshness.reason}</span>
                  <details className="mt-1">
                  <summary className="cursor-pointer text-[10px] text-zinc-500 hover:text-zinc-300">Price data details</summary>
                  <small>
                    Prices updated · D1 {formatWat(s.dataFreshness.dailyFetchedAt)} · {s.timeframe} {formatWat(s.dataFreshness.entryFetchedAt)} · 15m {formatWat(s.dataFreshness.monitoringFetchedAt)}
                  </small>
                  <small>
                    Latest candles · D1 {formatWat(s.dataFreshness.latestDailyCandleAt)} · {s.timeframe} {formatWat(s.dataFreshness.latestEntryCandleAt)} · 15m {formatWat(s.dataFreshness.latestMonitoringCandleAt)}
                  </small>
                  <small>
                    Latest completed candles · D1 {formatWat(s.dataFreshness.latestDailyCandleCloseAt)} · {s.timeframe} {formatWat(s.dataFreshness.latestEntryCandleCloseAt)} · 15m {formatWat(s.dataFreshness.latestMonitoringCandleCloseAt)}
                  </small>
                  {s.dataFreshness.storedPrice != null && (
                    <small>
                      Stored 15m close · {s.dataFreshness.storedPrice.toFixed(priceDigits(s.pair))} · {formatWat(s.dataFreshness.storedPriceAt)} · Not a live quote
                    </small>
                  )}
                  </details>
                </div>
              )}
              <div className="signal-stage-grid">
                <div><span>Trend</span><strong>{s.dailyTrend}</strong></div>
                <div><span>{s.strategyName === "Trend Trading" ? "Momentum" : "Pullback"}</span><strong>{s.pullbackDetected}</strong></div>
                <div><span>Entry</span><strong>{s.entryConfirmation}</strong></div>
                <div><span>Risk</span><strong>{s.riskValidation}</strong></div>
              </div>
              {s.aiAnalysis && (
                <div className="ai-explanation my-3">
                  <div className="ai-explanation-title">
                    <BrainCircuit size={14} /> OPENAI CANDLE REVIEW
                  </div>
                  <p>{s.aiAnalysis.summary}</p>
                  <small className="muted tiny">
                    {s.aiAnalysis.verdict} · explanation only; it does not set direction or trade levels
                  </small>
                  {s.aiAnalysis.reasons.map((reason) => (
                    <small className="muted tiny block mt-2" key={reason}>{reason}</small>
                  ))}
                  {s.aiAnalysis.riskFlags.length > 0 && (
                    <small className="muted tiny block mt-2">
                      Risk notes: {s.aiAnalysis.riskFlags.join(" ")}
                    </small>
                  )}
                  <small className="muted tiny block mt-2">
                    Advisory levels only; verify the current candle and risk before trading.
                  </small>
                </div>
              )}
              {analysisErrors[s.pair] && (
                <p role="alert" className="micro-disclaimer red my-2">
                  {analysisErrors[s.pair]}
                </p>
              )}
              <div className="signal-card-facts">
                <span>{s.regime}</span>
                <span>
                  {s.passed}/{s.total} rules passed
                </span>
                <span>EMA20 {s.ema20.toFixed(priceDigits(s.pair))}</span>
              </div>
              <div className="signal-card-footer flex flex-wrap justify-between gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-auto px-3 py-2"
                  onClick={() => onSelect(s)}
                >
                  Review signal <ChevronRight size={14} />
                </Button>
                <Button
                  variant="default"
                  size="sm"
                  className="h-auto px-3 py-2"
                  disabled={Boolean(analyzingPairs[s.pair])}
                  onClick={() => onAnalyze(s)}
                >
                  {analyzingPairs[s.pair]
                    ? <><LoaderCircle size={14} className="animate-spin" /> Checking candles...</>
                    : <><BrainCircuit size={14} /> {s.aiAnalysis ? "Analyze again" : "AI Analysis"}</>}
                </Button>
              </div>
            </article>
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
            <span>Load at least 60 completed entry-timeframe candles per pair before evaluating the EMA20 pullback.</span>
          </div>
        )}
      </section>
      <p className="micro-disclaimer">
        Technical indicators describe historical prices. They are not predictions or verified probabilities.
      </p>
    </div>
  );
}
