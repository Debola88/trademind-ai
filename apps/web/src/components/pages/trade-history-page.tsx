"use client";

import { Activity, AlertTriangle, BookOpen, CheckCircle2, History, CircleDollarSign } from "lucide-react";
import { ChoiceSwitch, MetricCard, PanelTitle, PositionsTable, money } from "./shared";
import type { Position } from "@trademind/shared/trademind-types";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { TradeJournal } from "@/components/journal/trade-journal";

export function TradeHistory({
  positions,
  onJournal,
}: {
  positions: Position[];
  onJournal: (id: string, journal: string) => void;
}) {
  const [filter, setFilter] = useState<"ALL" | "OPEN" | "CLOSED">("ALL");
  const [shown, setShown] = useState(10);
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
          value={String(positions.length)}
          icon={History}
          foot="Saved paper trades"
          tone="blue"
        />
        <MetricCard
          label="Open positions"
          value={String(openPositions.length)}
          icon={Activity}
          foot="Not yet closed"
          tone="purple"
        />
        <MetricCard
          label="Closed trades"
          value={String(closedPositions.length)}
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
      <TradeJournal />
      <section className="panel">
        <PanelTitle
          title="Paper trades"
          subtitle="Paper trades only, with your notes. Trades on a broker account are in the journal above."
          action={
            <ChoiceSwitch
              label="Trade history filter"
              value={filter}
              onChange={(next) => { setFilter(next); setShown(10); }}
              options={[["ALL", "All"], ["OPEN", "Open"], ["CLOSED", "Closed"]]}
            />
          }
        />
        {visiblePositions.length ? (
          <>
            <PositionsTable positions={visiblePositions.slice(0, shown)} onJournal={onJournal} />
            {visiblePositions.length > shown && (
              <div className="mt-3 text-center">
                <Button variant="secondary" size="sm" onClick={() => setShown((count) => count + 10)}>
                  Show more ({visiblePositions.length - shown} left)
                </Button>
              </div>
            )}
          </>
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
                : "Your paper trades will appear here."}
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
