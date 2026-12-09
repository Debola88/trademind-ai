"use client";

import Link from "next/link";
import { useMemo } from "react";
import { AlertTriangle, CheckCircle2, Info, Lock } from "lucide-react";
import type { StrategyReport } from "@trademind/shared/backtest/report";
import { reportFindings, type ReportFinding } from "@trademind/shared/backtest/findings";
import { decodeTradeLog } from "@trademind/shared/prop/simulate";
import { PanelTitle } from "../pages/shared";

/** Findings shown on the free plan; Pro sees them all. */
const FREE_FINDINGS = 2;

const ICON: Record<ReportFinding["tone"], { icon: typeof Info; className: string }> = {
  warn: { icon: AlertTriangle, className: "text-amber-400" },
  info: { icon: Info, className: "text-sky-400" },
  good: { icon: CheckCircle2, className: "text-emerald-400" },
};

/** "What this means": plain-English findings from the report, by fixed rules (no AI). */
export function ReportFindings({ report, all }: { report: StrategyReport; all: boolean }) {
  const findings = useMemo(() => reportFindings(report, decodeTradeLog(report.tradeLog)), [report]);
  if (findings.length === 0) return null;
  const shown = all ? findings : findings.slice(0, FREE_FINDINGS);
  const hidden = findings.length - shown.length;

  return (
    <section className="panel" aria-label="What this means">
      <PanelTitle title="What this means" subtitle="What stands out in these results, in plain words. Look into these before changing the rules." />
      <ul className="mt-3 space-y-3">
        {shown.map((finding) => {
          const { icon: Icon, className } = ICON[finding.tone];
          return (
            <li key={finding.id} className="flex items-start gap-2.5">
              <Icon className={`mt-0.5 size-4 shrink-0 ${className}`} aria-hidden />
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-zinc-100">{finding.title}</p>
                <p className="mt-0.5 text-[12px] leading-5 text-zinc-400">{finding.detail}</p>
                {finding.action && <p className="mt-0.5 text-[12px] leading-5 text-zinc-300">{finding.action}</p>}
              </div>
            </li>
          );
        })}
      </ul>
      {hidden > 0 && (
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-zinc-800 pt-3 text-[12px] text-zinc-300">
          <Lock className="size-3.5 text-brand-300" aria-hidden />
          {hidden} more {hidden === 1 ? "finding" : "findings"} about this test with Pro.
          <Link href="/billing" className="font-semibold text-brand-300 hover:underline">Upgrade</Link>
        </p>
      )}
    </section>
  );
}
