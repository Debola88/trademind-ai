"use client";

import { useState } from "react";
import { EXAMPLE_CURVES } from "@/lib/launch/example-curves";
import { EXAMPLE_RESULTS } from "@/lib/launch/example-results";
import styles from "./landing.module.css";
import { CountUp, Reveal, useInView } from "./motion";
import { SectionTitle } from "./sections";

// The strategies tested while building CorraTrade, with their real
// out-of-sample results. None passed, and the page says so: that is the point.

const STRATEGIES = EXAMPLE_RESULTS.filter((result) => EXAMPLE_CURVES[result.name]);

const W = 640;
const H = 300;
const PAD = { left: 44, right: 12, top: 16, bottom: 28 };

function chart(points: Array<[string, number]>) {
  const values = points.map(([, r]) => r);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const span = max - min || 1;
  const x = (index: number) => PAD.left + (index / Math.max(points.length - 1, 1)) * (W - PAD.left - PAD.right);
  const y = (value: number) => PAD.top + (1 - (value - min) / span) * (H - PAD.top - PAD.bottom);
  const line = points.map(([, r], index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)},${y(r).toFixed(1)}`).join(" ");
  const area = `${line} L${x(points.length - 1).toFixed(1)},${y(0).toFixed(1)} L${x(0).toFixed(1)},${y(0).toFixed(1)} Z`;
  const ticks = Array.from({ length: 5 }, (_, index) => min + (span * index) / 4);
  const months = points.filter((_, index) => index % Math.ceil(points.length / 4) === 0).map(([date], index, all) => ({
    label: new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }),
    x: x(points.indexOf(all[index])),
  }));
  return { line, area, ticks, y, zero: y(0), months };
}

export function BacktestReplay() {
  const [active, setActive] = useState(0);
  const [ref, visible] = useInView<HTMLDivElement>();
  const result = STRATEGIES[active];
  const points = EXAMPLE_CURVES[result.name];
  const totalR = points.at(-1)?.[1] ?? 0;
  const { line, area, ticks, y, zero, months } = chart(points);

  const stats = [
    { label: "Trades", value: result.trades, decimals: 0 },
    { label: "Average R", value: result.avgR, decimals: 2, suffix: "R", tone: result.avgR < 0 ? "text-[var(--rose)]" : "text-[var(--lime)]" },
    { label: "Win rate", value: result.winRatePct, decimals: 0, suffix: "%" },
    { label: "Profit factor", value: result.profitFactor, decimals: 2 },
    { label: "Total", value: totalR, decimals: 1, suffix: "R", tone: totalR < 0 ? "text-[var(--rose)]" : "text-[var(--lime)]" },
  ];

  return (
    <section id="testing" className="relative scroll-mt-20 overflow-hidden py-24 sm:py-32">
      <div className="pointer-events-none absolute -left-40 top-1/3 h-[30rem] w-[30rem] rounded-full bg-[var(--lime)]/[0.06] blur-3xl" />
      <div className="mx-auto grid max-w-[1200px] items-center gap-12 px-5 sm:px-8 lg:grid-cols-[0.85fr_1.15fr]">
        <div>
          <SectionTitle index="03" label="Testing">
            Watch an idea <span className={`${styles.serif} text-[#c9ccd1]`}>fail</span> before it costs you a dollar.
          </SectionTitle>
          <Reveal delay={100}>
            <p className="mt-5 max-w-md text-[14px] leading-relaxed text-[var(--muted)]">
              These are the strategies we tested while building CorraTrade, on a year of price history they were never tuned on, with
              trading costs included. None passed, and every report said so plainly. Yours gets the same honesty.
            </p>
          </Reveal>
          <Reveal delay={160}>
            <div role="tablist" aria-label="Example strategies" className="mt-7 flex w-fit flex-wrap gap-1 rounded-2xl border border-[var(--line)] bg-white/[0.02] p-1">
              {STRATEGIES.map((strategy, index) => (
                <button
                  key={strategy.name}
                  role="tab"
                  type="button"
                  aria-selected={index === active}
                  onClick={() => setActive(index)}
                  className={`rounded-full px-3.5 py-1.5 text-[12px] transition-colors ${index === active ? "bg-[var(--lime)] font-medium text-[#0b0d07]" : "text-[var(--muted)] hover:text-[var(--text)]"}`}
                >
                  {strategy.name}
                </button>
              ))}
            </div>
          </Reveal>
          <Reveal delay={220}>
            <dl className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {stats.map((stat) => (
                <div key={`${result.name}-${stat.label}`} className="rounded-xl border border-[var(--line)] bg-white/[0.02] px-3.5 py-3">
                  <dt className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-[var(--dim)]">{stat.label}</dt>
                  <dd className={`mt-1.5 text-[20px] font-semibold tracking-tight ${stat.tone ?? ""}`}>
                    <CountUp value={stat.value} decimals={stat.decimals} suffix={stat.suffix} duration={1200} />
                  </dd>
                </div>
              ))}
              <div className="rounded-xl border border-[var(--rose)]/25 bg-[var(--rose)]/[0.06] px-3.5 py-3">
                <dt className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-[var(--dim)]">Go-live check</dt>
                <dd className="mt-1.5 text-[16px] font-semibold tracking-tight text-[var(--rose)]">Did not pass</dd>
              </div>
            </dl>
            {result.note && <p className="mt-3 text-[12px] text-[var(--dim)]">{result.note}.</p>}
          </Reveal>
        </div>

        <Reveal delay={120}>
          <div ref={ref} className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-5 shadow-[0_30px_100px_-40px_rgba(0,0,0,0.9)] [background-image:linear-gradient(135deg,rgba(95,227,242,0.06),transparent_40%)]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[14px] font-medium">Equity curve, in R</p>
                <p className="font-mono text-[10px] text-[var(--dim)]">{result.name} · {result.scope} · out-of-sample trades only</p>
              </div>
              <span className="flex items-center gap-1.5 rounded-full border border-[var(--lime)]/30 bg-[var(--lime-soft)] px-2.5 py-1 font-mono text-[10px] text-[var(--lime)]">
                <i className={`${styles.replayDot} h-1.5 w-1.5 rounded-full bg-[var(--lime)]`} /> Replaying
              </span>
            </div>
            <svg viewBox={`0 0 ${W} ${H}`} className="mt-4 w-full" role="img" aria-label={`${result.name}: equity curve ending at ${totalR.toFixed(1)}R over ${result.trades} trades`}>
              <defs>
                <linearGradient id="curve-fill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="#ff6b81" stopOpacity="0" />
                  <stop offset="100%" stopColor="#ff6b81" stopOpacity="0.22" />
                </linearGradient>
              </defs>
              {ticks.map((tick) => (
                <g key={tick}>
                  <line x1={PAD.left} x2={W - PAD.right} y1={y(tick)} y2={y(tick)} stroke="rgba(255,255,255,0.05)" />
                  <text x={PAD.left - 8} y={y(tick) + 3} textAnchor="end" className="fill-[#5c636d] font-mono text-[9px]">{tick.toFixed(0)}R</text>
                </g>
              ))}
              <line x1={PAD.left} x2={W - PAD.right} y1={zero} y2={zero} stroke="rgba(255,255,255,0.18)" strokeDasharray="3 4" />
              {months.map((month) => (
                <text key={month.label + month.x} x={month.x} y={H - 8} textAnchor="middle" className="fill-[#5c636d] font-mono text-[9px]">{month.label}</text>
              ))}
              {visible && (
                <g key={result.name}>
                  <path d={area} fill="url(#curve-fill)" className={styles.curveArea} />
                  <path d={line} pathLength={1} fill="none" stroke={totalR < 0 ? "#ff6b81" : "#d4f94a"} strokeWidth="2" strokeLinejoin="round" className={styles.curve} />
                </g>
              )}
            </svg>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
