"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Lock, ShieldCheck } from "lucide-react";
import type { ChallengeState } from "@trademind/shared/prop/guard";
import type { HealthLevel, HealthPoint, StrategyHealth } from "@trademind/shared/strategy-runner/health";
import { strategiesApi, type Deployment } from "@/lib/client/strategies-api";
import { signedR } from "@/lib/client/format";
import { PanelTitle, cx } from "../pages/shared";

const LIGHT: Record<HealthLevel, { dot: string; text: string }> = {
  on_track: { dot: "bg-emerald-400", text: "text-emerald-300" },
  watch: { dot: "bg-amber-400", text: "text-amber-300" },
  off_track: { dot: "bg-rose-400", text: "text-rose-300" },
  losing_test: { dot: "bg-orange-400", text: "text-orange-300" },
  early: { dot: "bg-sky-400", text: "text-sky-300" },
  waiting: { dot: "bg-zinc-500", text: "text-zinc-400" },
  untested: { dot: "bg-zinc-500", text: "text-zinc-400" },
  signals: { dot: "bg-zinc-500", text: "text-zinc-400" },
};
// Problems first.
const ORDER: HealthLevel[] = ["off_track", "losing_test", "watch", "early", "on_track", "waiting", "untested", "signals"];
const MODE: Record<Deployment["mode"], string> = { signals: "Signals", paper: "Paper", broker: "Broker" };
const pct = (value: number) => `${value >= 0 ? "+" : "−"}${Math.abs(Math.round(value * 10) / 10)}%`;

/** Live running total of R inside the range the test suggests (2 spreads either side of its average). */
function HealthChart({ points }: { points: HealthPoint[] }) {
  if (points.length < 2) return null;
  const width = 240;
  const height = 64;
  const values = points.flatMap((point) => [point.low, point.high, point.live, 0]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const last = points[points.length - 1].n;
  const x = (n: number) => ((n - points[0].n) / Math.max(1, last - points[0].n)) * width;
  const y = (value: number) => height - ((value - min) / span) * height;
  const line = (pick: (point: HealthPoint) => number) => points.map((point, index) => `${index ? "L" : "M"}${x(point.n).toFixed(1)},${y(pick(point)).toFixed(1)}`).join(" ");
  const band = `${line((point) => point.high)} ${[...points].reverse().map((point) => `L${x(point.n).toFixed(1)},${y(point.low).toFixed(1)}`).join(" ")} Z`;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-16 w-full" preserveAspectRatio="none" role="img" aria-label="Live results against the range the test suggested">
      <path d={band} className="fill-zinc-700/40" />
      <path d={line((point) => point.expected)} className="fill-none stroke-zinc-500" strokeWidth={1} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
      <line x1={0} x2={width} y1={y(0)} y2={y(0)} className="stroke-zinc-700" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      <path d={line((point) => point.live)} className="fill-none stroke-brand-300" strokeWidth={1.75} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

type Row = { deployment: Deployment; health: StrategyHealth & { curve?: HealthPoint[] }; challenge: ChallengeState | null };

/**
 * Overview: one light per running strategy, answering "is it behaving like
 * the strategy I tested?". Hidden when nothing is running.
 */
export function StrategyHealthCard() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [chart, setChart] = useState(false);

  useEffect(() => {
    let live = true;
    const load = () =>
      strategiesApi
        .overview()
        .then((overview) => {
          const deployments = [...overview.strategies.map((row) => row.deployment), ...overview.orphanedDeployments.map((row) => row.deployment)].filter(
            (deployment): deployment is Deployment => Boolean(deployment && deployment.status !== "stopped"),
          );
          const next = deployments
            .filter((deployment) => overview.health?.[deployment.id])
            .map((deployment) => ({ deployment, health: overview.health[deployment.id], challenge: overview.challenges?.[deployment.id] ?? null }))
            .sort((a, b) => ORDER.indexOf(a.health.level) - ORDER.indexOf(b.health.level));
          if (live) {
            setRows(next);
            setChart(Boolean(overview.healthChart));
          }
        })
        .catch(() => live && setRows([]));
    void load();
    // Results change as trades close; refresh while the page is open.
    const timer = setInterval(() => document.visibilityState === "visible" && void load(), 120_000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);

  if (!rows || rows.length === 0) return null;
  const needsLook = rows.filter((row) => row.health.level === "watch" || row.health.level === "off_track" || row.health.level === "losing_test").length;

  return (
    <section className="panel" aria-label="Strategy health">
      <PanelTitle
        title="Strategy health"
        subtitle={needsLook ? `${needsLook} of ${rows.length} running ${rows.length === 1 ? "strategy needs" : "strategies need"} a look` : "Is each running strategy behaving like its test?"}
        action={<Link href="/strategies" className="text-[11px] text-brand-300 hover:underline">My strategies</Link>}
      />
      <ul className="mt-3 divide-y divide-zinc-800/80">
        {rows.map(({ deployment, health, challenge }) => {
          const light = LIGHT[health.level];
          return (
            <li key={deployment.id} className="grid gap-3 py-3 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,1fr)_15rem] md:items-center">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className={cx("size-2.5 shrink-0 rounded-full", light.dot)} aria-hidden />
                  <Link href={`/strategies?open=${deployment.id}`} className="truncate text-[13px] font-medium text-zinc-100 hover:underline">{deployment.name}</Link>
                  <span className={cx("text-[12px] font-semibold", light.text)}>{health.label}</span>
                  <span className="text-[11px] text-zinc-500">
                    {MODE[deployment.mode]}{deployment.status === "paused" ? " · paused" : ""}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-5 text-zinc-400">{health.reason}</p>
                {health.level !== "signals" && health.level !== "untested" && health.trades > 0 && (
                  <p className="mt-0.5 text-[11px] tabular-nums text-zinc-500">
                    {Math.min(health.trades, health.targetTrades)} of {health.targetTrades} trades · live {signedR(health.avgR)} a trade · test {signedR(health.testAvgR)}
                  </p>
                )}
                {challenge && deployment.propChallenge && (
                  <p className="mt-1 text-[11px] leading-5 text-zinc-300">
                    {/* Inline, so the icon stays with the first word when the line wraps on phones. */}
                    <ShieldCheck size={12} className="mr-1 inline align-[-2px] text-brand-300" aria-hidden />
                    {deployment.propChallenge.ruleset.name} · {challenge.phaseName}: {pct(challenge.profitPct)} of +{challenge.targetPct}% · lost today {Math.round(challenge.lossTodayPct * 10) / 10}% of {challenge.dailyLimitPct}%
                    {challenge.targetReached && <span className="text-emerald-300"> · target reached</span>}
                  </p>
                )}
              </div>
              {chart && health.curve && health.curve.length > 1 ? (
                <div>
                  <HealthChart points={health.curve} />
                  <p className="mt-0.5 text-[10px] text-zinc-500">Live total (yellow) in the test&apos;s likely range (grey)</p>
                </div>
              ) : !chart && health.trades > 1 && health.level !== "signals" && health.level !== "untested" ? (
                <Link href="/billing" className="flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-zinc-200">
                  <Lock size={12} className="text-brand-300" aria-hidden /> See live results against the test&apos;s range with Pro
                </Link>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
