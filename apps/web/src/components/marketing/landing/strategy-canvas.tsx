"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { Check, Play, Zap } from "lucide-react";
import styles from "./landing.module.css";
import { prefersReducedMotion } from "./motion";

// The hero's product picture: a strategy drawn as connected rule blocks, the
// checks a test runs, and the moments that follow. Decorative only; every
// claim on the page is in the surrounding text.

/** Wires in the graph's own coordinates (viewBox 600 × 320), shared by the SVG and the blocks. */
const WIRES = [
  "M170,59 C212,59 204,159 245,159",
  "M170,159 L245,159",
  "M170,259 C212,259 204,159 245,159",
  "M355,159 C396,159 390,71 430,71",
  "M355,159 C396,159 390,250 430,250",
];

type Block = { x: number; y: number; w: number; h: number; tag: string; tagColor: string; title: string; detail: string; tone?: "logic" | "action" | "risk"; delay: number };

const BLOCKS: Block[] = [
  { x: 20, y: 30, w: 150, h: 58, tag: "Signal", tagColor: "var(--cyan)", title: "RSI(14) crosses above 30", detail: "1-hour chart", delay: 300 },
  { x: 20, y: 130, w: 150, h: 58, tag: "Filter", tagColor: "var(--cyan)", title: "Daily close > EMA 200", detail: "trend is up", delay: 420 },
  { x: 20, y: 230, w: 150, h: 58, tag: "Filter", tagColor: "var(--cyan)", title: "07:00–16:00 UTC", detail: "London and New York", delay: 540 },
  { x: 245, y: 125, w: 110, h: 68, tag: "Logic", tagColor: "var(--violet)", title: "ALL", detail: "3 of 3 conditions", tone: "logic", delay: 700 },
  { x: 430, y: 40, w: 150, h: 62, tag: "Action", tagColor: "var(--lime)", title: "Buy · risk 1%", detail: "at the next candle's open", tone: "action", delay: 880 },
  { x: 430, y: 210, w: 150, h: 80, tag: "Risk", tagColor: "var(--rose)", title: "Stop 1.5 × ATR", detail: "Target 2R · flat for the weekend", tone: "risk", delay: 1000 },
];

const CHECKS = [
  { label: "Tested on unseen data", value: "5 windows" },
  { label: "Costs taken out", value: "spread · slippage" },
  { label: "Enough trades", value: "216" },
  { label: "Range of outcomes", value: "2,000 runs" },
];

const pct = (value: number, of: number) => `${(value / of) * 100}%`;

export function StrategyCanvas() {
  // SVG pulses ignore CSS, so they are only drawn when motion is welcome.
  const [moving, setMoving] = useState(false);
  useEffect(() => setMoving(!prefersReducedMotion()), []);

  return (
    <div className="relative" aria-hidden="true">
      <div className={`${styles.canvasFrame} relative overflow-hidden rounded-2xl bg-[var(--panel)]`}>
        {/* Window bar */}
        <div className="flex items-center gap-3 border-b border-[var(--line)] px-3 py-2.5 sm:px-4">
          <span className="hidden gap-1.5 sm:flex">
            <i className="h-2.5 w-2.5 rounded-full bg-white/10" />
            <i className="h-2.5 w-2.5 rounded-full bg-white/10" />
            <i className="h-2.5 w-2.5 rounded-full bg-white/10" />
          </span>
          <span className="truncate rounded-md border border-[var(--line)] bg-white/[0.03] px-2 py-1 font-mono text-[10px] text-[var(--muted)]">
            <span className="text-[var(--lime)]">◆</span> Trend pullback v3 · EUR/USD · H1
          </span>
          <span className="ml-auto flex items-center gap-2 text-[10px] text-[var(--muted)]">
            <span className="hidden items-center gap-1.5 sm:flex"><i className="h-1.5 w-1.5 rounded-full bg-[var(--lime)]" /> Paper</span>
            <span className="flex items-center gap-1 rounded-md bg-[var(--lime)] px-2 py-1 font-medium text-[#0b0d07]"><Play size={10} /> Run test</span>
          </span>
        </div>

        <div className="grid lg:grid-cols-[170px_minmax(0,1fr)_230px]">
          {/* Building blocks */}
          <div className="hidden border-r border-[var(--line)] p-3 lg:block">
            <div className="mb-3 rounded-md border border-[var(--line)] px-2 py-1.5 text-[10px] text-[var(--dim)]">Search blocks</div>
            {[
              ["Indicators", ["EMA", "RSI", "ATR", "Stochastic"]],
              ["Logic", ["All / any", "Crosses"]],
              ["Exits", ["Stop", "Target", "Time stop"]],
            ].map(([group, items]) => (
              <div key={group as string} className="mb-3">
                <p className="mb-1.5 font-mono text-[9px] uppercase tracking-[0.18em] text-[var(--dim)]">{group}</p>
                {(items as string[]).map((item) => (
                  <p key={item} className="flex items-center gap-2 py-1 text-[11px] text-[var(--muted)]">
                    <i className="h-1.5 w-1.5 rounded-sm bg-white/15" /> {item}
                  </p>
                ))}
              </div>
            ))}
          </div>

          {/* The strategy graph */}
          <div className="relative p-3 sm:p-5 [container-type:inline-size]">
            <div className="relative aspect-[600/320] w-full">
              <svg viewBox="0 0 600 320" className="absolute inset-0 h-full w-full" fill="none">
                {WIRES.map((d, index) => (
                  <g key={d}>
                    <path d={d} stroke="rgba(255,255,255,0.08)" strokeWidth="2" />
                    <path d={d} className={styles.wire} stroke={index < 3 ? "var(--cyan)" : "var(--lime)"} strokeOpacity="0.7" strokeWidth="1.4" />
                    {moving && (
                      <circle r="3" fill={index < 3 ? "var(--cyan)" : "var(--lime)"}>
                        <animateMotion dur="2.6s" repeatCount="indefinite" begin={`${index * 0.35}s`} path={d} keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.6 0 0.4 1" />
                      </circle>
                    )}
                  </g>
                ))}
              </svg>
              {BLOCKS.map((block) => (
                <div
                  key={block.title}
                  className={`${styles.node} absolute flex flex-col justify-center rounded-lg border px-[1.6cqw] ${
                    block.tone === "logic"
                      ? "border-[var(--violet)]/40 bg-[#15132a]"
                      : block.tone === "action"
                        ? "border-[var(--lime)]/35 bg-[#141a08]"
                        : block.tone === "risk"
                          ? "border-[var(--rose)]/30 bg-[#1d0e12]"
                          : "border-[var(--line-strong)] bg-[var(--panel-2)]"
                  }`}
                  style={{ left: pct(block.x, 600), top: pct(block.y, 320), width: pct(block.w, 600), height: pct(block.h, 320), "--delay": `${block.delay}ms` } as CSSProperties}
                >
                  <span className="font-mono text-[clamp(6px,1.35cqw,9px)] uppercase tracking-[0.16em]" style={{ color: block.tagColor }}>{block.tag}</span>
                  <span className={`truncate font-medium text-[var(--text)] ${block.tone === "logic" ? "text-[clamp(10px,3cqw,18px)]" : "text-[clamp(7px,1.75cqw,11.5px)]"}`}>{block.title}</span>
                  <span className="truncate text-[clamp(6px,1.4cqw,9px)] text-[var(--dim)]">{block.detail}</span>
                </div>
              ))}
            </div>
          </div>

          {/* What the test checks */}
          <div className="hidden border-l border-[var(--line)] p-4 lg:block">
            <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-[var(--dim)]">Go-live check</p>
            <p className="mt-2 text-[22px] font-semibold tracking-tight">Walk-forward</p>
            <p className="text-[10px] text-[var(--dim)]">EUR/USD · GBP/USD · USD/JPY · AUD/USD</p>
            <ul className="mt-4 space-y-2">
              {CHECKS.map((check, index) => (
                <li key={check.label} className={`${styles.check} flex items-center justify-between gap-2 rounded-md border border-[var(--line)] bg-white/[0.02] px-2.5 py-2`} style={{ "--delay": `${index * 700}ms` } as CSSProperties}>
                  <span className="flex items-center gap-2 text-[10.5px] text-[var(--muted)]">
                    <span className="grid h-3.5 w-3.5 place-items-center rounded-full bg-[var(--lime)] text-[#0b0d07]"><Check size={9} strokeWidth={3} /></span>
                    {check.label}
                  </span>
                  <span className="font-mono text-[9.5px] text-[var(--text)]">{check.value}</span>
                </li>
              ))}
            </ul>
            <p className="mt-4 border-t border-[var(--line)] pt-3 text-[10px] leading-4 text-[var(--dim)]">A plain pass or fail, against standards fixed before the test.</p>
          </div>
        </div>
      </div>

      {/* Moments that follow, floating over the frame */}
      <div
        className={`${styles.toast} absolute -left-4 top-[34%] xl:-left-10 hidden items-center gap-2.5 rounded-xl border border-[var(--line-strong)] bg-[#0f1216]/95 px-3 py-2.5 shadow-2xl backdrop-blur lg:flex`}
        style={{ "--delay": "1600ms" } as CSSProperties}
      >
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-[var(--lime-soft)] text-[var(--lime)]"><Check size={14} strokeWidth={3} /></span>
        <span>
          <span className="block text-[11.5px] font-medium">Test complete</span>
          <span className="block font-mono text-[9.5px] text-[var(--dim)]">216 trades · 4 pairs · costs in</span>
        </span>
      </div>
      <div
        className={`${styles.toast} absolute -bottom-10 -right-4 hidden xl:-right-10 items-center gap-2.5 rounded-xl border border-[var(--line-strong)] bg-[#0f1216]/95 px-3 py-2.5 shadow-2xl backdrop-blur lg:flex`}
        style={{ "--delay": "2300ms" } as CSSProperties}
      >
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-[var(--cyan)]/15 text-[var(--cyan)]"><Zap size={14} /></span>
        <span>
          <span className="block text-[11.5px] font-medium">Paper order filled · <span className="text-[var(--lime)]">BUY</span></span>
          <span className="block font-mono text-[9.5px] text-[var(--dim)]">EUR/USD 0.42 lots @ 1.08542</span>
        </span>
      </div>
    </div>
  );
}
