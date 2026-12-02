import type { CSSProperties, ReactNode } from "react";
import { BRAND_NAME } from "@trademind/shared/brand";
import { cn } from "@/components/ui/button";
import { CorraMark } from "@/components/marketing/landing/brand";
import { serif } from "./fonts";
import styles from "./auth.module.css";

// The pieces the account pages share: the backdrop, the logo, and the
// illustrative chart on the sign-in page. Motion lives in auth.module.css.

/** Delay for a staggered entrance, as a CSS variable. */
export const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as CSSProperties;

export const enter = styles.enter;

/** The full-page dark backdrop with a dot grid and a slowly drifting lime glow. */
export function AuthBackdrop({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <main className={cn(styles.backdrop, serif.variable, "relative isolate min-h-svh overflow-hidden text-zinc-100", className)}>
      <div aria-hidden="true" className={cn(styles.glow, "pointer-events-none absolute -inset-[10%] -z-10")} />
      <div aria-hidden="true" className={cn(styles.dotGrid, "pointer-events-none absolute inset-0 -z-10")} />
      {children}
    </main>
  );
}

export function BrandLockup({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      {/* The landing page's mark, with its colour set here: --lime only exists on the home page. */}
      <span className="[--lime:#d4f94a]">
        <CorraMark size={30} />
      </span>
      <span className="text-[17px] font-semibold tracking-tight text-zinc-50" aria-label={BRAND_NAME}>
        corra<span className="font-normal text-zinc-400">trade</span>
      </span>
    </span>
  );
}

/** Words that rise in one after another, starting at `start` ms. */
export function RisingWords({ text, start = 0, step = 70, className }: { text: string; start?: number; step?: number; className?: string }) {
  return (
    <span className={className}>
      {text.split(" ").map((word, index) => (
        <span key={index} className={styles.word} style={delay(start + index * step)}>
          {word}
          {" "}
        </span>
      ))}
    </span>
  );
}

export const serifClass = styles.serif;
export const sheen = styles.sheen;

// ------------------------------------------------------------ the chart

type Candle = { open: number; high: number; low: number; close: number };

/** A fixed, made-up price path: an uptrend, a pullback, then a move higher. */
function sampleCandles(): Candle[] {
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const drift = [0.9, 1.1, -0.4, 1.3, 0.8, 1.2, -0.7, 1.4, 0.6, 1.0, -0.3, 1.1, 0.9, -1.2, -1.4, -0.9, -0.6, 0.4, 1.6, 1.3, 0.7, 1.5, 0.9, -0.5, 1.2, 1.4, 0.8, 1.1];
  let price = 20;
  return drift.map((step) => {
    const open = price;
    const close = open + step * 2.2 + (random() - 0.5) * 1.2;
    const high = Math.max(open, close) + random() * 1.8 + 0.3;
    const low = Math.min(open, close) - random() * 1.8 - 0.3;
    price = close;
    return { open, high, low, close };
  });
}

const CANDLES = sampleCandles();

/**
 * An illustrative chart for the sign-in page: candles draw in, then a
 * strategy's entry, stop and target, with a forward-test readout. Clearly
 * labelled as an illustration, not live data.
 */
export function StrategyShowcase({ start = 500 }: { start?: number }) {
  const width = 300;
  const height = 132;
  const pad = 8;
  const gutter = 44; // room on the right for the Target / Entry / Stop labels
  const lows = CANDLES.map((candle) => candle.low);
  const highs = CANDLES.map((candle) => candle.high);
  const min = Math.min(...lows) - 3;
  const max = Math.max(...highs) + 6;
  const y = (value: number) => pad + ((max - value) / (max - min)) * (height - pad * 2);
  const slot = (width - pad * 2 - gutter) / CANDLES.length;
  const x = (index: number) => pad + slot * index + slot / 2;

  // The setup: entry after the pullback (candle 18), stop under its low, target at 2R.
  const entryIndex = 18;
  const entry = CANDLES[entryIndex].close;
  const stop = Math.min(...CANDLES.slice(14, 18).map((candle) => candle.low)) - 0.6;
  const target = entry + (entry - stop) * 2;
  const last = CANDLES[CANDLES.length - 1];
  const candlesDone = start + CANDLES.length * 45;

  const level = (value: number, colour: string, label: string, delayMs: number) => (
    <g className={styles.level} style={delay(delayMs)}>
      <line x1={x(entryIndex)} x2={width - gutter + 2} y1={y(value)} y2={y(value)} stroke={colour} strokeWidth="1" strokeOpacity="0.8" />
      <text x={width - gutter + 6} y={y(value) + 2.5} fontSize="7" fontFamily="var(--font-mono), monospace" fill={colour} fillOpacity="0.9">
        {label}
      </text>
    </g>
  );

  return (
    <figure className={cn(styles.float, "relative rounded-2xl border border-white/[0.07] bg-[#0c0e12]/85 p-5 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)] backdrop-blur-xl")}>
      <figcaption className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2.5">
          <span className="font-mono text-[12px] font-medium text-zinc-100">EUR/USD</span>
          <span className="rounded-md bg-brand-300/10 px-1.5 py-0.5 font-mono text-[10px] text-brand-300">H1</span>
          <span className="text-[11px] text-zinc-500">Trend pullback</span>
        </span>
        <span className="rounded-full border border-white/10 px-2 py-0.5 text-[10px] tracking-wide text-zinc-400">Illustrative</span>
      </figcaption>

      <svg viewBox={`0 0 ${width} ${height}`} className="mt-4 h-auto w-full" role="img" aria-label="Illustration of a strategy entering a trade after a pullback">
        {[0.25, 0.5, 0.75].map((fraction) => (
          <line key={fraction} x1="0" x2={width} y1={height * fraction} y2={height * fraction} stroke="white" strokeOpacity="0.04" />
        ))}
        {CANDLES.map((candle, index) => {
          const up = candle.close >= candle.open;
          const colour = up ? "#45D9AD" : "#FB858A";
          const top = y(Math.max(candle.open, candle.close));
          const bodyHeight = Math.max(1.2, Math.abs(y(candle.open) - y(candle.close)));
          return (
            <g key={index} className={styles.candle} style={delay(start + index * 45)}>
              <line x1={x(index)} x2={x(index)} y1={y(candle.high)} y2={y(candle.low)} stroke={colour} strokeOpacity="0.7" strokeWidth="1" />
              <rect x={x(index) - slot * 0.3} y={top} width={slot * 0.6} height={bodyHeight} rx="0.8" fill={colour} fillOpacity={up ? 0.85 : 0.75} />
            </g>
          );
        })}
        {level(target, "#D4F94A", "Target 2R", candlesDone + 100)}
        {level(entry, "#ECEEF1", "Entry", candlesDone + 250)}
        {level(stop, "#FB858A", "Stop", candlesDone + 400)}
        <g className={styles.fade} style={delay(candlesDone + 300)}>
          <circle cx={x(entryIndex)} cy={y(entry)} r="3" fill="#D4F94A" />
          <circle cx={x(entryIndex)} cy={y(entry)} r="6" fill="none" stroke="#D4F94A" strokeOpacity="0.35" />
        </g>
        <g className={styles.fade} style={delay(candlesDone)}>
          <circle className={styles.pulse} cx={x(CANDLES.length - 1)} cy={y(last.close)} r="2.5" fill="#45D9AD" />
          <circle cx={x(CANDLES.length - 1)} cy={y(last.close)} r="2.5" fill="#45D9AD" />
        </g>
      </svg>

      <div className={cn(styles.fade, "mt-4 grid grid-cols-3 gap-3 border-t border-white/[0.06] pt-4")} style={delay(candlesDone + 500)}>
        <div>
          <p className="text-[10px] uppercase tracking-[0.14em] text-zinc-500">Forward test</p>
          <p className="mt-1 font-mono text-[13px] text-zinc-100">18 <span className="text-zinc-500">/ 30</span></p>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.06]">
            <div className={cn(styles.progress, "h-full w-[60%] rounded-full bg-brand-300")} style={delay(candlesDone + 700)} />
          </div>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-[0.14em] text-zinc-500">Average</p>
          <p className="mt-1 font-mono text-[13px] text-emerald-300">+0.42R</p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-[0.14em] text-zinc-500">Mode</p>
          <p className="mt-1 text-[13px] text-zinc-100">Paper</p>
        </div>
      </div>
    </figure>
  );
}
