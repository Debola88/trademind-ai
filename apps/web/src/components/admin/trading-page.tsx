"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "../ui/button";
import { AdminHeading, useAdminApi } from "./admin-shell";
import { AdminTable, TableFilters, useAdminList, type Column } from "./admin-table";
import { ago, dateTime, num, Pill, Section } from "./admin-format";
import { useErrorToast } from "@/lib/client/use-error-toast";

type Deployment = { id: string; name: string; mode: string; status: string; instruments: string[]; pausedReason: string | null; createdAt: string; lastRunAt: string | null; owner: { id: string; email: string; username: string | null }; trades: number };
type Health = {
  pause: { paused: boolean; reason: string | null; since: string | null; by: string | null };
  states: Array<{ state: string; count: number }>;
  orders: Array<{ id: string; symbol: string; direction: string; state: string; planned: number; fill: number | null; slippagePoints: number | null; pnl: number | null; risk: number; currency: string; error: string | null; createdAt: string; owner: string; environment: string | null }>;
  connections: Array<{ id: string; broker: string; environment: string; label: string; status: string; last_error: string | null; consecutive_failures: number; email: string; username: string | null }>;
  killSwitches: Array<{ id: string; who: string; since: string }>;
  skipReasons: Array<{ reason: string; count: number }>;
};

export function TradingPage({ canPause, canGlobalPause }: { canPause: boolean; canGlobalPause: boolean }) {
  const call = useAdminApi();
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState("");
  useErrorToast(error);
  const [notice, setNotice] = useState("");
  const list = useAdminList<{ deployments: Deployment[]; total: number; page: number; pageSize: number }>("/api/admin/trading/deployments");
  const load = useCallback(() => {
    call<Health>("/api/admin/trading").then(setHealth, (cause) => setError(cause instanceof Error ? cause.message : "Trading could not be loaded."));
  }, [call]);
  useEffect(load, [load]);

  async function pauseOne(row: Deployment) {
    const reason = window.prompt(`Why pause "${row.name}"? The owner is told this.`);
    if (!reason?.trim()) return;
    try {
      await call(`/api/admin/trading/deployments/${row.id}`, { method: "POST", body: { reason } });
      setNotice(`"${row.name}" is paused and its owner has been told.`);
      list.reload();
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "It could not be paused.");
    }
  }

  async function globalPause(paused: boolean) {
    const reason = paused ? window.prompt("Why pause ALL broker trading? Users see this reason on skipped orders.") : null;
    if (paused && !reason?.trim()) return;
    try {
      await call("/api/admin/trading/pause", { method: "POST", body: { paused, reason } });
      load();
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Broker trading could not be changed.");
    }
  }

  const columns: Column<Deployment>[] = [
    { key: "name", label: "Strategy", sort: "name", render: (row) => <span><span className="block text-zinc-100">{row.name}</span><span className="text-[11px] text-zinc-500">{row.instruments.join(", ")}</span></span>, csv: (row) => row.name },
    { key: "owner", label: "Owner", sort: "owner", render: (row) => (row.owner.username ? `@${row.owner.username}` : row.owner.email), csv: (row) => row.owner.email },
    { key: "mode", label: "Mode", sort: "mode", render: (row) => <Pill tone={row.mode === "broker" ? "brand" : "zinc"}>{row.mode}</Pill>, csv: (row) => row.mode },
    { key: "status", label: "Status", sort: "status", render: (row) => <span title={row.pausedReason ?? undefined}><Pill tone={row.status === "active" ? "green" : row.status === "paused" ? "amber" : "zinc"}>{row.status}</Pill></span>, csv: (row) => row.status },
    { key: "trades", label: "Trades", sort: "trades", align: "right", render: (row) => row.trades, csv: (row) => row.trades },
    { key: "last_run", label: "Last checked", sort: "last_run", render: (row) => ago(row.lastRunAt), csv: (row) => row.lastRunAt ?? "" },
    ...(canPause ? [{ key: "act", label: "", render: (row: Deployment) => (row.status === "active" ? <button type="button" onClick={(event) => { event.stopPropagation(); void pauseOne(row); }} className="text-[11px] text-rose-200 hover:underline">Pause</button> : null) }] : []),
  ];

  return (
    <div className="space-y-4">
      <AdminHeading title="Trading" description="Every user's running strategies and broker orders. Slippage is how far a fill was from the planned entry, in points; positive means worse than planned." />
      {notice && <p className="rounded-md border border-zinc-700 bg-zinc-900/60 px-3 py-2 text-[12px] text-zinc-200" role="status">{notice}</p>}
      {health && (
        <Section title="All broker trading" actions={canGlobalPause && (health.pause.paused
          ? <Button size="sm" onClick={() => void globalPause(false)}>Resume broker trading</Button>
          : <Button size="sm" variant="ghost" className="text-rose-200" onClick={() => void globalPause(true)}>Pause all broker trading</Button>)}>
          {health.pause.paused ? (
            <p className="flex items-start gap-2 text-[12px] text-amber-200"><AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" /> Paused {ago(health.pause.since)} by {health.pause.by ?? "the owner"}: {health.pause.reason}. No new broker orders are created or sent; open positions keep their stops and targets at the broker.</p>
          ) : (
            <p className="text-[12px] text-zinc-400">Running normally. {canGlobalPause ? "Pausing stops every new broker order at once (for example during a broker outage); open positions are not closed." : ""}</p>
          )}
        </Section>
      )}
      <Section title="Running strategies">
        <TableFilters search="Search strategy or owner" filters={[
          { key: "status", label: "Status", options: [["active", "Running"], ["paused", "Paused"], ["stopped", "Stopped"]] },
          { key: "mode", label: "Mode", options: [["signals", "Signals"], ["paper", "Paper"], ["broker", "Broker"]] },
        ]} />
        {list.error && <p className="mb-2 text-[12px] text-rose-300">{list.error}</p>}
        <AdminTable columns={columns} rows={list.data?.deployments ?? null} total={list.data?.total ?? 0} page={list.data?.page ?? 1} pageSize={list.data?.pageSize ?? 50} defaultSort="created" rowKey={(row) => row.id} exportName="corratrade-running-strategies" />
      </Section>
      {health && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Orders in the last 30 days">
              <ul className="flex flex-wrap gap-2 text-[12px]">{health.states.length === 0 ? <li className="text-zinc-500">None.</li> : health.states.map((row) => <li key={row.state}><Pill tone={row.state === "failed" ? "red" : row.state === "open" ? "green" : "zinc"}>{row.state}: {row.count}</Pill></li>)}</ul>
              <h3 className="mt-4 text-[11px] font-medium text-zinc-400">Why signals were skipped (7 days)</h3>
              <ul className="mt-1 space-y-1 text-[12px]">{health.skipReasons.length === 0 ? <li className="text-zinc-500">Nothing skipped.</li> : health.skipReasons.map((row) => <li key={row.reason} className="flex justify-between gap-3"><span className="text-zinc-300">{row.reason}</span><span className="font-mono text-zinc-400">{row.count}</span></li>)}</ul>
            </Section>
            <Section title="Connections with problems">
              <ul className="space-y-1.5 text-[12px]">
                {health.connections.length === 0 && <li className="text-zinc-500">All connections are healthy.</li>}
                {health.connections.map((row) => <li key={row.id}><span className="text-zinc-200">{row.label}</span> <span className="text-zinc-500">({row.username ? `@${row.username}` : row.email}, {row.environment})</span> <Pill tone="red">{row.status} · {row.consecutive_failures} failures</Pill>{row.last_error && <span className="block text-[11px] text-zinc-500">{row.last_error.slice(0, 140)}</span>}</li>)}
              </ul>
              <h3 className="mt-4 text-[11px] font-medium text-zinc-400">Kill switches on</h3>
              <ul className="mt-1 space-y-1 text-[12px]">{health.killSwitches.length === 0 ? <li className="text-zinc-500">None.</li> : health.killSwitches.map((row) => <li key={row.id}>{row.who} <span className="text-zinc-500">since {dateTime(row.since)}</span></li>)}</ul>
            </Section>
          </div>
          <Section title="Latest broker orders">
            <div className="overflow-x-auto">
              <table className="w-full min-w-180 text-left text-[12px]">
                <thead className="text-[10px] text-zinc-500"><tr>{["When", "Owner", "Market", "Side", "State", "Planned", "Fill", "Slippage (pts)", "Result"].map((label) => <th key={label} className="py-1 font-medium">{label}</th>)}</tr></thead>
                <tbody className="divide-y divide-zinc-900">
                  {health.orders.length === 0 && <tr><td colSpan={9} className="py-3 text-zinc-500">No broker orders yet.</td></tr>}
                  {health.orders.map((row) => (
                    <tr key={row.id}>
                      <td className="py-1.5 text-zinc-400">{dateTime(row.createdAt)}</td><td>{row.owner}</td><td>{row.symbol} <span className="text-zinc-500">{row.environment}</span></td><td>{row.direction}</td>
                      <td title={row.error ?? undefined}><Pill tone={row.state === "failed" ? "red" : row.state === "open" ? "green" : "zinc"}>{row.state}</Pill></td>
                      <td className="font-mono">{row.planned}</td><td className="font-mono">{row.fill ?? "—"}</td>
                      <td className={`font-mono ${row.slippagePoints !== null && row.slippagePoints > 1 ? "text-amber-300" : ""}`}>{num(row.slippagePoints, 1)}</td>
                      <td className="font-mono">{row.pnl !== null && row.risk ? `${(row.pnl / row.risk).toFixed(2)}R` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
        </>
      )}
    </div>
  );
}
