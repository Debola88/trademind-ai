"use client";

import { Check } from "lucide-react";
import { CountUp, Reveal, useInView } from "./motion";
import { SectionTitle } from "./sections";
import styles from "./landing.module.css";

// One made-up strategy, shown so a visitor can see the shape of a test result.
// The numbers come from a fixed, seeded sequence of 142 trades, so the page
// never changes between visits and the stats always agree with the curve. It is
// labelled as an example wherever it appears: it is not a real result.

export const EXAMPLE_NAME = "Hourly RSI pullback";

function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 142 trades: wins pay about 1.9R after costs, losses cost about 1.05R. */
function exampleTrades() {
  const next = seeded(20260);
  return Array.from({ length: 142 }, () => (next() < 0.47 ? 1.9 + (next() - 0.5) * 0.3 : -1.05 + (next() - 0.5) * 0.1));
}

const TRADES = exampleTrades();
const CURVE = TRADES.reduce<number[]>((all, r) => [...all, (all.at(-1) ?? 0) + r], [0]);
const WINS = TRADES.filter((r) => r > 0);
const LOSSES = TRADES.filter((r) => r < 0);
const TOTAL = CURVE.at(-1) ?? 0;
const STATS = {
  trades: TRADES.length,
  avgR: TOTAL / TRADES.length,
  winRate: (WINS.length / TRADES.length) * 100,
  profitFactor: WINS.reduce((a, b) => a + b, 0) / Math.abs(LOSSES.reduce((a, b) => a + b, 0)),
  total: TOTAL,
};

const W = 640;
const H = 300;
const PAD = { left: 44, right: 12, top: 16, bottom: 28 };

function chart(points: number[]) {
  const min = Math.min(0, ...points);
  const max = Math.max(0, ...points);
  const span = max - min || 1;
  const x = (index: number) => PAD.left + (index / (points.length - 1)) * (W - PAD.left - PAD.right);
  const y = (value: number) => PAD.top + (1 - (value - min) / span) * (H - PAD.top - PAD.bottom);
  const line = points.map((value, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(" ");
  const area = `${line} L${x(points.length - 1).toFixed(1)},${y(0).toFixed(1)} L${x(0).toFixed(1)},${y(0).toFixed(1)} Z`;
  const step = Math.max(5, Math.ceil(span / 4 / 5) * 5);
  const ticks: number[] = [];
  for (let tick = Math.ceil(min / step) * step; tick <= max; tick += step) ticks.push(tick);
  const marks = [0, 35, 70, 105, 140].map((trade) => ({ trade, x: x(trade) }));
  return { line, area, ticks, y, zero: y(0), marks };
}

const CHECKS = ["Tested on price history the rules never saw", "Spread, slippage and commission taken out", "Enough trades to mean something", "Holds up across a range of outcomes"];

export function ExampleStrategy() {
  const [ref, visible] = useInView<HTMLDivElement>();
  const { line, area, ticks, y, zero, marks } = chart(CURVE);
  const stats = [
    { label: "Trades", value: STATS.trades, decimals: 0 },
    { label: "Average R", value: STATS.avgR, decimals: 2, suffix: "R" },
    { label: "Win rate", value: STATS.winRate, decimals: 0, suffix: "%" },
    { label: "Profit factor", value: STATS.profitFactor, decimals: 2 },
  ];

  return (
    <section id="example" className="relative scroll-mt-20 overflow-hidden py-24 sm:py-32">
      <div className="mx-auto grid max-w-[1200px] items-center gap-12 px-5 sm:px-8 lg:grid-cols-[0.85fr_1.15fr]">
        <div>
          <SectionTitle index="03" label="Example">
            What a test result <span className={`${styles.serif} text-[#c9ccd1]`}>looks like.</span>
          </SectionTitle>
          <Reveal delay={100}>
            <p className="mt-5 max-w-md text-[14px] leading-relaxed text-[var(--muted)]">
              This strategy is made up, so you can see the shape of a report. Yours gets the same one, on real prices, with every cost
              included and a plain pass or fail at the end.
            </p>
          </Reveal>
          <Reveal delay={160}>
            <dl className="mt-7 grid grid-cols-2 gap-2.5">
              {stats.map((stat) => (
                <div key={stat.label} className="rounded-xl border border-[var(--line)] bg-white/[0.02] px-3.5 py-3">
                  <dt className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-[var(--dim)]">{stat.label}</dt>
                  <dd className="mt-1.5 text-[20px] font-semibold tracking-tight">
                    <CountUp value={stat.value} decimals={stat.decimals} suffix={stat.suffix} duration={1200} />
                  </dd>
                </div>
              ))}
            </dl>
            <ul className="mt-5 space-y-2">
              {CHECKS.map((check) => (
                <li key={check} className="flex items-center gap-2.5 text-[13px] text-[var(--muted)]">
                  <span className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-[var(--lime)] text-[#0b0d07]"><Check size={10} strokeWidth={3} /></span>
                  {check}
                </li>
              ))}
            </ul>
          </Reveal>
        </div>

        <Reveal delay={120}>
          <div ref={ref} className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-5 shadow-[0_30px_100px_-40px_rgba(0,0,0,0.9)]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[14px] font-medium">{EXAMPLE_NAME} · EUR/USD · H1</p>
                <p className="font-mono text-[10px] text-[var(--dim)]">Equity curve in R, one step per trade</p>
              </div>
              <span className="rounded-full border border-[var(--line-strong)] px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-[var(--muted)]">Example · not a real result</span>
            </div>
            <svg viewBox={`0 0 ${W} ${H}`} className="mt-4 w-full" role="img" aria-label={`Made-up example: an equity curve rising to ${TOTAL.toFixed(0)}R over ${STATS.trades} trades`}>
              <defs>
                <linearGradient id="example-fill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="#d4f94a" stopOpacity="0.2" />
                  <stop offset="100%" stopColor="#d4f94a" stopOpacity="0" />
                </linearGradient>
              </defs>
              {ticks.map((tick) => (
                <g key={tick}>
                  <line x1={PAD.left} x2={W - PAD.right} y1={y(tick)} y2={y(tick)} stroke="rgba(255,255,255,0.05)" />
                  <text x={PAD.left - 8} y={y(tick) + 3} textAnchor="end" className="fill-[#5c636d] font-mono text-[9px]">{tick}R</text>
                </g>
              ))}
              <line x1={PAD.left} x2={W - PAD.right} y1={zero} y2={zero} stroke="rgba(255,255,255,0.18)" strokeDasharray="3 4" />
              {marks.map((mark) => (
                <text key={mark.trade} x={mark.x} y={H - 8} textAnchor="middle" className="fill-[#5c636d] font-mono text-[9px]">{mark.trade}</text>
              ))}
              {visible && (
                <g>
                  <path d={area} fill="url(#example-fill)" className={styles.curveArea} />
                  <path d={line} pathLength={1} fill="none" stroke="#d4f94a" strokeWidth="2" strokeLinejoin="round" className={styles.curve} />
                </g>
              )}
            </svg>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3 text-[12px]">
              <span className="text-[var(--dim)]">Made-up numbers, for illustration. Results describe the past and are not a promise.</span>
              <span className="font-medium text-[var(--lime)]">Go-live check: passed (example)</span>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
