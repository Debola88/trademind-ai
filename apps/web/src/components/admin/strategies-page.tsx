"use client";

import { useRouter } from "next/navigation";
import type { AdminStrategyRow } from "@trademind/api/lib/admin/strategies";
import { AdminHeading } from "./admin-shell";
import { AdminTable, TableFilters, useAdminList, type Column } from "./admin-table";
import { day, num, pct, Pill, rValue } from "./admin-format";

type List = { strategies: AdminStrategyRow[]; total: number; page: number; pageSize: number };

const COLUMNS: Column<AdminStrategyRow>[] = [
  {
    key: "name",
    label: "Strategy",
    sort: "name",
    render: (row) => (
      <span>
        <span className="block text-zinc-100">{row.name}</span>
        <span className="block text-[11px] text-zinc-500">{row.timeframe ?? "?"}{row.test && !row.test.current && <> · <span className="text-amber-300">edited since last test</span></>}</span>
      </span>
    ),
    csv: (row) => row.name,
  },
  { key: "owner", label: "Owner", sort: "owner", render: (row) => (row.ownerUsername ? `@${row.ownerUsername}` : row.ownerEmail), csv: (row) => row.ownerUsername ?? row.ownerEmail },
  { key: "trades", label: "Test trades", sort: "trades", align: "right", render: (row) => row.test?.trades ?? "—", csv: (row) => row.test?.trades ?? "" },
  { key: "win", label: "Win %", sort: "win_rate", align: "right", render: (row) => pct(row.test?.winRatePct), csv: (row) => row.test?.winRatePct ?? "" },
  {
    key: "avg_r",
    label: "Avg R (95% range)",
    sort: "avg_r",
    align: "right",
    render: (row) => (row.test ? <span title={`95% range ${rValue(row.test.ciLowR)} to ${rValue(row.test.ciHighR)}`}>{rValue(row.test.avgR)}<span className="block text-[10px] text-zinc-500">{rValue(row.test.ciLowR)} … {rValue(row.test.ciHighR)}</span></span> : "—"),
    csv: (row) => row.test?.avgR ?? "",
  },
  { key: "pf", label: "Profit factor", sort: "profit_factor", align: "right", render: (row) => num(row.test?.profitFactor), csv: (row) => row.test?.profitFactor ?? "" },
  { key: "gate", label: "Go-live gate", sort: "gate", render: (row) => (row.test ? (row.test.gatePassed ? <Pill tone="green">passed</Pill> : <Pill tone="zinc">not passed</Pill>) : <span className="text-zinc-500">not tested</span>), csv: (row) => (row.test ? (row.test.gatePassed ? "passed" : "not passed") : "not tested") },
  { key: "live", label: "Live trades", sort: "live_trades", align: "right", render: (row) => (row.live.trades ? `${row.live.trades} · ${pct(row.live.winRatePct, 0)}` : row.live.running ? "running" : "—"), csv: (row) => row.live.trades },
  { key: "live_r", label: "Live avg R", sort: "live_avg_r", align: "right", render: (row) => rValue(row.live.avgR), csv: (row) => row.live.avgR ?? "" },
  { key: "updated", label: "Last edited", sort: "updated", render: (row) => day(row.updatedAt), csv: (row) => row.updatedAt.slice(0, 10) },
];

export function StrategiesPage() {
  const router = useRouter();
  const { data, error } = useAdminList<List>("/api/admin/strategies");
  return (
    <div>
      <AdminHeading
        title="Strategies"
        description="Every saved strategy in the app with its latest test and live results. The default order puts strategies with at least 30 test trades first, best average R first; fewer trades are greyed out, because a 5-for-5 win rate says almost nothing. Opening a strategy is recorded in the audit log."
      />
      <TableFilters
        search="Search strategy, owner email or username"
        filters={[
          { key: "timeframe", label: "Timeframe", options: [["M15", "15 min"], ["H1", "1 hour"], ["H4", "4 hours"], ["D1", "Daily"]] },
          { key: "gate", label: "Gate", options: [["passed", "Passed"], ["failed", "Not passed"]] },
          { key: "minTrades", label: "Test trades", options: [["30", "30 or more"], ["100", "100 or more"]] },
          { key: "running", label: "Running", options: [["yes", "Running now"]] },
        ]}
      />
      {error && <p className="mb-2 text-[12px] text-rose-300" role="alert">{error}</p>}
      <AdminTable
        columns={COLUMNS}
        rows={data?.strategies ?? null}
        total={data?.total ?? 0}
        page={data?.page ?? 1}
        pageSize={data?.pageSize ?? 50}
        defaultSort="rank"
        rowKey={(row) => row.id}
        onRowClick={(row) => router.push(`/admin/strategies/${row.id}`)}
        rowClassName={(row) => (!row.test || !row.test.trusted ? "opacity-60" : undefined)}
        exportName="corratrade-strategies"
        empty="No strategies match."
      />
    </div>
  );
}
