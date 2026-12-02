"use client";

import type { RunSummary } from "@/lib/tester/api";
import { formatR } from "@/lib/tester/format";
import { SmallButton } from "../builder/controls";
import { PanelTitle, cx } from "../pages/shared";
import { StackTable } from "../ui/stack-table";

const STATUS_LABEL: Record<string, string> = {
  started: "Running or unfinished",
  completed: "Completed",
  failed: "Failed or cancelled",
};

export function RunHistory({
  runs,
  viewingId,
  busy,
  error,
  onView,
  onReuseRules,
}: {
  runs: RunSummary[] | null;
  viewingId: string | null;
  busy: boolean;
  error: string | null;
  onView: (run: RunSummary) => void;
  onReuseRules: (run: RunSummary) => void;
}) {
  return (
    <section className="panel">
      <PanelTitle
        title="Past tests"
        subtitle="Each test keeps the exact rules it used. Reports are stored as your browser reported them."
      />
      {error && (
        <p role="alert" className="micro-disclaimer red">
          {error}
        </p>
      )}
      {runs === null ? (
        <p className="micro-disclaimer">Loading…</p>
      ) : runs.length === 0 ? (
        <p className="micro-disclaimer">No tests yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <StackTable className="w-full min-w-[640px] text-left text-xs text-zinc-300">
            <thead className="text-zinc-500">
              <tr>
                <th className="py-2 pr-3 font-medium">When</th>
                <th className="py-2 pr-3 font-medium">Strategy</th>
                <th className="py-2 pr-3 font-medium">Pairs</th>
                <th className="py-2 pr-3 font-medium">Trades</th>
                <th className="py-2 pr-3 font-medium">Average</th>
                <th className="py-2 pr-3 font-medium">Gate</th>
                <th className="py-2 font-medium" />
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => {
                const done = run.status === "completed";
                return (
                  <tr key={run.id} className={cx("border-t border-zinc-800", run.id === viewingId && "bg-brand-400/5")}>
                    <td className="py-2 pr-3">{run.createdAt.slice(0, 16).replace("T", " ")}</td>
                    <td className="py-2 pr-3 text-zinc-100">{run.strategyName}</td>
                    <td className="py-2 pr-3">{run.pairs.join(", ")}</td>
                    <td className="py-2 pr-3">{done ? run.tradeCount : "-"}</td>
                    <td className={cx("py-2 pr-3", done && ((run.avgR ?? 0) >= 0 ? "green" : "red"))}>
                      {done ? formatR(run.avgR) : (STATUS_LABEL[run.status] ?? run.status)}
                    </td>
                    <td className="py-2 pr-3">{done ? (run.gatePassed ? "Passed" : "Not passed") : "-"}</td>
                    <td className="flex gap-2 py-2">
                      {done && (
                        <SmallButton onClick={() => onView(run)} disabled={busy}>
                          View report
                        </SmallButton>
                      )}
                      <SmallButton onClick={() => onReuseRules(run)} disabled={busy}>
                        Use these rules
                      </SmallButton>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </StackTable>
        </div>
      )}
    </section>
  );
}
