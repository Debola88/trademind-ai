"use client";

import { Activity, AlertTriangle, BookOpen, CheckCircle2, History, CircleDollarSign } from "lucide-react";
import { MetricCard, PanelTitle, PositionsTable, money } from "./shared";
import type { Position } from "@trademind/shared/trademind-types";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export function TradeHistory({
  positions,
  onJournal,
}: {
  positions: Position[];
  onJournal: (id: string, journal: string) => void;
}) {
  const [filter, setFilter] = useState<"ALL" | "OPEN" | "CLOSED">("ALL");
  const openPositions = positions.filter((position) => position.status === "OPEN");
  const closedPositions = positions.filter((position) => position.status === "CLOSED");
  const visiblePositions =
    filter === "OPEN"
      ? openPositions
      : filter === "CLOSED"
        ? closedPositions
        : positions;
  return (
    <div className="dashboard-stack">
      <div className="metrics-grid">
        <MetricCard
          label="Trades logged"
          value={String(positions.length).padStart(2, "0")}
          icon={History}
          foot="Persisted paper trades"
          tone="blue"
        />
        <MetricCard
          label="Open positions"
          value={String(openPositions.length).padStart(2, "0")}
          icon={Activity}
          foot="Not yet closed"
          tone="purple"
        />
        <MetricCard
          label="Closed trades"
          value={String(closedPositions.length).padStart(2, "0")}
          icon={CheckCircle2}
          foot="Manually or automatically closed"
          tone="green"
        />
        <MetricCard
          label="Ledger P&L"
          value={money(positions.reduce((a, p) => a + p.pnl, 0))}
          icon={CircleDollarSign}
          foot="Realized plus open marked P&L"
          tone="cyan"
        />
      </div>
      <section className="panel">
        <PanelTitle
          title="Trade journal"
          subtitle="Persisted paper-trade journal for this browser session"
          action={
            <div className="filter-pills" aria-label="Trade history filter">
              {(["ALL", "OPEN", "CLOSED"] as const).map((value) => (
                <Button
                  variant="ghost"
                  size="sm"
                  key={value}
                  className={`h-auto rounded-sm px-[9px] py-[6px] text-[9px] ${filter === value ? "selected bg-slate-800 text-cyan-300" : "text-slate-400"}`}
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                >
                  {value === "ALL"
                    ? "All"
                    : value === "OPEN"
                      ? "Open"
                      : "Closed"}
                </Button>
              ))}
            </div>
          }
        />
        {visiblePositions.length ? (
          <PositionsTable positions={visiblePositions} onJournal={onJournal} />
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
                ? "Closed trades will appear here after you close a position or its stored candle hits a stop or target."
                : "Paper trades saved to PostgreSQL will appear here."}
            </span>
          </div>
        )}
        <div className="notice-box compact-notice">
          <AlertTriangle size={16} />
          <p>
            Forward paper results are not independently validated. This journal
            is not evidence of an edge and does not authorize live trading.
          </p>
        </div>
      </section>
    </div>
  );
}
