"use client";

import { Activity, AlertTriangle, BookOpen, CheckCircle2, History, CircleDollarSign } from "lucide-react";
import { MetricCard, PanelTitle, PositionsTable, money } from "./shared";
import type { Position } from "@/lib/trademind-types";
import { useState } from "react";

export function TradeHistory({ positions }: { positions: Position[] }) {
  const [filter, setFilter] = useState<"ALL" | "OPEN" | "CLOSED">("ALL");
  const visiblePositions = filter === "CLOSED" ? [] : positions;
  return (
    <div className="dashboard-stack">
      <div className="metrics-grid">
        <MetricCard
          label="Trades logged"
          value={String(positions.length).padStart(2, "0")}
          icon={History}
          foot="Current demo session"
          tone="blue"
        />
        <MetricCard
          label="Open positions"
          value={String(positions.length).padStart(2, "0")}
          icon={Activity}
          foot="Not yet closed"
          tone="purple"
        />
        <MetricCard
          label="Closed trades"
          value="00"
          icon={CheckCircle2}
          foot="No closed demo trades yet"
          tone="green"
        />
        <MetricCard
          label="Session P&L"
          value={money(positions.reduce((a, p) => a + p.pnl, 0))}
          icon={CircleDollarSign}
          foot="Illustrative unrealized value"
          tone="cyan"
        />
      </div>
      <section className="panel">
        <PanelTitle
          title="Trade journal"
          subtitle="Local simulated positions for this session"
          action={
            <div className="filter-pills" aria-label="Trade history filter">
              {(["ALL", "OPEN", "CLOSED"] as const).map((value) => (
                <button
                  key={value}
                  className={filter === value ? "selected" : ""}
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                >
                  {value === "ALL"
                    ? "All"
                    : value === "OPEN"
                      ? "Open"
                      : "Closed"}
                </button>
              ))}
            </div>
          }
        />
        {visiblePositions.length ? (
          <PositionsTable positions={visiblePositions} />
        ) : (
          <div className="empty-state">
            {filter === "CLOSED" ? (
              <CheckCircle2 size={24} />
            ) : (
              <BookOpen size={24} />
            )}
            <strong>
              {filter === "CLOSED"
                ? "No closed trades yet"
                : "No trade records yet"}
            </strong>
            <span>
              {filter === "CLOSED"
                ? "This demo does not have a close-trade action yet, so no completed trades are recorded."
                : "Your simulated open positions will appear here."}
            </span>
          </div>
        )}
        <div className="notice-box compact-notice">
          <AlertTriangle size={16} />
          <p>
            This journal is session-only. Trades are not persisted and do not
            represent verified historical performance.
          </p>
        </div>
      </section>
    </div>
  );
}
