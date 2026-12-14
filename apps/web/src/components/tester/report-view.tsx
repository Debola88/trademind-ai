"use client";

import { Activity, ShieldCheck, Target, TrendingDown } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { StrategyReport } from "@trademind/shared/backtest/report";
import type { StrategyWalkForwardResult } from "@trademind/shared/backtest/walk-forward";
import type { RSummary } from "@trademind/shared/strategy-validation";
import { cumulativeR, formatR, type CurvePoint } from "@/lib/tester/format";
import { MetricCard, PanelTitle, cx } from "../pages/shared";
import { StackTable } from "../ui/stack-table";
import { AccountSimulator } from "./account-simulator";
import { CrisisReplay } from "./crisis-replay";
import { PropChallenge } from "./prop-challenge";
import { RobustnessCheck, type RobustnessSource } from "./robustness-check";
import { ReportFindings } from "./report-findings";

function formatRange(summary: RSummary) {
  if (summary.ciLowR === null || summary.ciHighR === null) return "n/a";
  return `${formatR(summary.ciLowR)} to ${formatR(summary.ciHighR)}`;
}

function formatFactor(summary: RSummary) {
  if (summary.profitFactor === null) return "n/a";
  return Number.isFinite(summary.profitFactor) ? summary.profitFactor.toFixed(2) : "no losses";
}

function formatPercent(value: number | null) {
  return value === null ? "n/a" : `${value.toFixed(0)}%`;
}

function BreakdownTable({
  title,
  rows,
  extra,
}: {
  title: string;
  rows: Array<{ key: string; summary: RSummary; sharePct?: number }>;
  extra?: boolean;
}) {
  if (rows.length === 0) return null;
  return (
    <section className="panel">
      <PanelTitle title={title} />
      <div className="overflow-x-auto">
        <StackTable className="w-full min-w-[560px] text-left text-xs text-zinc-300">
          <thead className="text-zinc-500">
            <tr>
              <th className="py-2 pr-3 font-medium">Group</th>
              <th className="py-2 pr-3 font-medium">Trades</th>
              {extra && <th className="py-2 pr-3 font-medium">Share</th>}
              <th className="py-2 pr-3 font-medium">Average</th>
              <th className="py-2 pr-3 font-medium">95% range</th>
              <th className="py-2 pr-3 font-medium">Win rate</th>
              <th className="py-2 font-medium">Profit factor</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className="border-t border-zinc-800">
                <td className="py-2 pr-3 text-zinc-100">{row.key}</td>
                <td className="py-2 pr-3">{row.summary.trades}</td>
                {extra && <td className="py-2 pr-3">{formatPercent(row.sharePct ?? null)}</td>}
                <td className={cx("py-2 pr-3", (row.summary.avgR ?? 0) >= 0 ? "green" : "red")}>
                  {formatR(row.summary.avgR)}
                </td>
                <td className="py-2 pr-3">{formatRange(row.summary)}</td>
                <td className="py-2 pr-3">{formatPercent(row.summary.winRatePct)}</td>
                <td className="py-2">{formatFactor(row.summary)}</td>
              </tr>
            ))}
          </tbody>
        </StackTable>
      </div>
    </section>
  );
}

/**
 * A fresh run passes its `results` (the curve is computed from every trade);
 * a past run passes the `curve` that was stored with its report.
 */
export function ReportView({
  report,
  results,
  curve: storedCurve,
  propAccess,
  robustness,
  findings,
}: {
  report: StrategyReport;
  results?: StrategyWalkForwardResult[];
  curve?: CurvePoint[];
  /** Shows the prop challenge section, at this plan level. Left out where it does not belong (admin views). */
  propAccess?: "basic" | "full";
  /** Shows the "Is it overfit?" check: what the report came from, and whether the plan includes it. */
  robustness?: { source: RobustnessSource | null; allowed: boolean };
  /** Shows "What this means": the first findings on Free ("basic"), all of them on Pro ("full"). */
  findings?: "basic" | "full";
}) {
  const curve = storedCurve ?? cumulativeR(results ?? []);
  const { pooled, gate, monteCarlo } = report;

  if (report.tradeCount === 0) {
    return (
      <section className="panel">
        <PanelTitle title="No trades" subtitle="The rules never fired in the tested windows, or there was not enough history for one test window." />
        <p className="micro-disclaimer">Try more pairs, a longer history, or looser rules. If part of the rules can never be true, the rule check under the Run test button points to it.</p>
      </section>
    );
  }

  return (
    <div className="dashboard-stack">
      <section className="panel">
        <PanelTitle
          title={gate.passed ? "Go-live gate: passed" : "Go-live gate: not passed"}
          subtitle="Past results on data the rules were not shaped around. Not a prediction."
        />
        <div className="signal-card-facts">
          <strong className={gate.passed ? "green" : "red"}>
            {gate.passed
              ? "The rules show a measurable edge in this history. That is evidence, not a guarantee."
              : "The rules did not show a measurable edge after costs. Treat them as unproven."}
          </strong>
          {gate.checks.map((check) => (
            <span key={check.id}>
              {check.passed ? "✓" : "✗"} {check.label}: {check.actual}
            </span>
          ))}
        </div>
      </section>

      <div className="metrics-grid compact-metrics">
        <MetricCard
          label="Trades tested"
          value={String(pooled.trades)}
          icon={Activity}
          tone="blue"
          foot={`${report.foldCount} test windows${report.openAtWindowEnd > 0 ? `; ${report.openAtWindowEnd} open at a window end` : ""}`}
        />
        <MetricCard
          label="Average per trade"
          value={formatR(pooled.avgR)}
          icon={TrendingDown}
          tone={(pooled.avgR ?? 0) >= 0 ? "green" : "red"}
          foot={`95% range ${formatRange(pooled)}, after costs`}
        />
        <MetricCard
          label="Win rate"
          value={formatPercent(pooled.winRatePct)}
          icon={Target}
          tone="amber"
          foot="Share of trades that closed in profit"
        />
        <MetricCard
          label="Profit factor"
          value={formatFactor(pooled)}
          icon={ShieldCheck}
          tone={(pooled.profitFactor ?? 0) >= 1.2 ? "green" : "red"}
          foot="Gross profit divided by gross loss; the gate needs 1.2"
        />
      </div>

      {findings && <ReportFindings report={report} all={findings === "full"} />}

      <section className="panel">
        <PanelTitle
          title="Running total of R"
          subtitle="Each trade adds or subtracts its result in R, oldest first. Risk is 1% per trade."
        />
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={curve} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
              <XAxis dataKey="trade" stroke="#64748b" fontSize={11} tickLine={false} />
              <YAxis stroke="#64748b" fontSize={11} tickLine={false} width={44} />
              <Tooltip
                contentStyle={{ background: "#111318", border: "1px solid #334155", fontSize: 12 }}
                formatter={(value) => [`${Number(value).toFixed(2)}R`, "Total"]}
                labelFormatter={(label, payload) => `Trade ${label}${payload?.[0] ? ` · ${payload[0].payload.time}` : ""}`}
              />
              <Line type="monotone" dataKey="total" stroke="#22d3ee" strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>

      {robustness && <RobustnessCheck report={report} source={robustness.source} allowed={robustness.allowed} />}

      <BreakdownTable title="By pair" rows={report.byPair} />
      <BreakdownTable title="How trades ended" rows={report.byExitReason} extra />
      <BreakdownTable title="By direction" rows={report.byDirection} />
      <BreakdownTable title="By session (entry time, UTC)" rows={report.bySession} />
      <BreakdownTable title="By month" rows={report.byMonth} />
      {report.sensitivity.length > 0 && (
        <BreakdownTable
          title="Each setting held fixed across all test windows"
          rows={report.sensitivity.map((row) => ({ key: String(row.value), summary: row.summary }))}
        />
      )}

      {monteCarlo && (
        <section className="panel">
          <PanelTitle
            title="Drawdown and outcome range"
            subtitle="2,000 reshuffles of these trades at 1% risk each, to show how much luck matters."
          />
          <div className="signal-card-facts">
            <span>
              Largest drop from a peak: typically {monteCarlo.medianMaxDrawdownPct.toFixed(0)}%, and in 1 case
              in 20 worse than {monteCarlo.p95MaxDrawdownPct.toFixed(0)}%.
            </span>
            <span>
              Return over {monteCarlo.tradesPerRun} trades: typically {monteCarlo.medianReturnPct.toFixed(0)}%, and in
              1 case in 20 worse than {monteCarlo.p5ReturnPct.toFixed(0)}%.
            </span>
            <span>Chance of ending below the starting balance: {monteCarlo.probabilityOfLossPct.toFixed(0)}%.</span>
          </div>
        </section>
      )}

      <CrisisReplay tradeLog={report.tradeLog} />

      <AccountSimulator tradeLog={report.tradeLog} full={propAccess === "full"} />

      {propAccess && <PropChallenge tradeLog={report.tradeLog} access={propAccess} />}

      <p className="micro-disclaimer centered">
        Past results, not a prediction. Costs include spread, slippage and commission. Educational tool, not financial advice.
      </p>
    </div>
  );
}
