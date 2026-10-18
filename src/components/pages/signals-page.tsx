"use client";

import { Activity, ChevronRight, Clock3, Filter, Search, ShieldCheck, TrendingDown } from "lucide-react";
import { MetricCard, PanelTitle, cx } from "./shared";
import type { Signal } from "@/lib/trademind-types";

export function SignalsPage({
  signals,
  filter,
  setFilter,
  search,
  setSearch,
  onSelect,
}: {
  signals: Signal[];
  filter: string;
  setFilter: (v: string) => void;
  search: string;
  setSearch: (v: string) => void;
  onSelect: (v: Signal) => void;
}) {
  return (
    <div className="dashboard-stack">
      <div className="metrics-grid compact-metrics">
        <MetricCard
          label="Candidates today"
          value="08"
          icon={Activity}
          foot="Illustrative signal feed"
          tone="blue"
        />
        <MetricCard
          label="Awaiting confirmation"
          value="03"
          icon={Clock3}
          foot="Not yet eligible"
          tone="amber"
        />
        <MetricCard
          label="Strategy-qualified"
          value="02"
          icon={ShieldCheck}
          foot="Demo rule evaluation"
          tone="green"
        />
        <MetricCard
          label="Rejected setups"
          value="04"
          icon={TrendingDown}
          foot="Filtered by rules"
          tone="purple"
        />
      </div>
      <section className="panel">
        <PanelTitle
          title="Signal candidates"
          subtitle="Review evidence before accepting any simulated setup"
        />
        <div className="filters-row">
          <div className="search-field">
            <Search size={15} />
            <input
              id="global-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search pair or market regime"
            />
          </div>
          <div className="filter-pills">
            {["ALL", "BUY", "SELL", "WAIT"].map((v) => (
              <button
                key={v}
                className={filter === v ? "selected" : ""}
                onClick={() => setFilter(v)}
              >
                {v}
              </button>
            ))}
          </div>
          <button
            className="button secondary-button"
            onClick={() => {
              setSearch("");
              setFilter("ALL");
            }}
          >
            <Filter size={14} /> Reset
          </button>
        </div>
        <div className="signal-cards">
          {signals.map((s) => (
            <button
              key={s.pair}
              className="signal-card"
              onClick={() => onSelect(s)}
            >
              <div className="signal-card-top">
                <span
                  className={cx("direction-pill", s.direction.toLowerCase())}
                >
                  {s.direction} CANDIDATE
                </span>
                <span className="muted tiny">{s.time}</span>
              </div>
              <div className="signal-card-pair">
                {s.pair}
                <span>{s.timeframe}</span>
              </div>
              <div className="signal-prob-row">
                <div>
                  <strong>{s.probability}%</strong>
                  <small>Model estimate</small>
                </div>
                <div className="mini-progress">
                  <span style={{ width: `${s.probability}%` }} />
                </div>
              </div>
              <div className="signal-card-facts">
                <span>{s.regime}</span>
                <span>
                  {s.passed}/{s.total} rules passed
                </span>
                <span>R:R {s.rr}</span>
              </div>
              <div className="signal-card-footer">
                Review signal <ChevronRight size={14} />
              </div>
            </button>
          ))}
        </div>
        {signals.length === 0 && (
          <div className="empty-state">
            <Search size={24} />
            <strong>No matching signals</strong>
            <span>Change the filters or clear your search.</span>
          </div>
        )}
      </section>
      <p className="micro-disclaimer">
        Model estimates are experimental demo values, not verified probabilities
        of a profitable trade. Signal quality can change and losses are
        possible.
      </p>
    </div>
  );
}
