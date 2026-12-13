"use client";

import type { CSSProperties } from "react";
import { ShieldCheck, Sparkles } from "lucide-react";
import { ASSET_CLASS_LABELS, INSTRUMENTS } from "@trademind/shared/instruments/registry";
import styles from "./landing.module.css";
import { CorraMark } from "./brand";
import { CountUp, Reveal, SpotlightCard, Typewriter, useInView } from "./motion";
import { SectionTitle } from "./sections";

const PROMPT = "Buy EUR/USD when the hourly RSI crosses back above 30 in a daily uptrend. Stop 1.5 ATR, take profit at 2R, London and New York only.";

const GENERATED = [
  ["Entry", "RSI(14) on H1 crosses above 30"],
  ["Filter", "Daily close above EMA 200"],
  ["Filter", "Trades between 07:00 and 16:00 UTC"],
  ["Stop", "1.5 × ATR(14) from entry"],
  ["Target", "2 × the risk (2R)"],
];

// A sample of the brokers on the connect screen (OANDA, IG, Capital.com and cTrader directly; the rest through MetaTrader 4/5 or cTrader).
const BROKER_ROWS: string[][] = [
  ["OANDA", "IG", "Capital.com", "Exness", "IC Markets", "Pepperstone", "XM", "HFM", "Vantage", "FP Markets", "Octa", "FBS", "Tickmill", "Eightcap", "Deriv", "Admirals", "Alpari", "FXTM"],
  ["cTrader", "MetaTrader 4", "MetaTrader 5", "AvaTrade", "FxPro", "RoboForex", "JustMarkets", "ThinkMarkets", "Fusion Markets", "BlackBull", "GO Markets", "Swissquote", "Dukascopy", "FTMO", "FundedNext", "The5ers", "FundingPips", "Blue Guardian"],
];
const BROKER_COUNT = "45+";

function DescribeCard() {
  const [ref, visible] = useInView<HTMLDivElement>();
  return (
    <SpotlightCard className="h-full overflow-hidden rounded-2xl p-6 sm:p-7">
      <div ref={ref} className="grid h-full gap-6 lg:grid-cols-2">
        <div className="flex flex-col">
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-[var(--violet)]/30 bg-[var(--violet)]/10 px-2.5 py-1 text-[11px] text-[#bdb4ff]">
            <Sparkles size={12} /> Plain English
          </span>
          <h3 className="mt-5 text-[22px] font-semibold tracking-tight">
            Describe the trade.
            <span className={`${styles.serif} block text-[24px] text-[var(--muted)]`}>Get the rules.</span>
          </h3>
          <p className="mt-3 text-[13.5px] leading-relaxed text-[var(--muted)]">
            CorraTrade turns your words into exact, testable rules, lists every assumption it made, and asks when something is
            unclear. Anything it cannot turn into a rule, it tells you.
          </p>
          <div className="mt-auto flex flex-wrap gap-2 pt-5">
            {["No code", "Assumptions shown", "Edit in words later"].map((chip) => (
              <span key={chip} className="rounded-full border border-[var(--line)] px-2.5 py-1 text-[11px] text-[var(--muted)]">{chip}</span>
            ))}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--line)] bg-black/45 p-4" aria-hidden="true">
          <p className="font-mono text-[9.5px] uppercase tracking-[0.18em] text-[var(--dim)]">› You wrote</p>
          <p className="mt-2 min-h-[4.5rem] text-[12.5px] leading-relaxed text-[var(--text)]">
            <Typewriter text={PROMPT} />
          </p>
          <p className="mt-4 font-mono text-[9.5px] uppercase tracking-[0.18em] text-[var(--violet)]">◆ The rules</p>
          <ul className="mt-2 space-y-1.5">
            {GENERATED.map(([kind, rule], index) => (
              <li
                key={rule}
                className={`flex items-baseline gap-2.5 rounded-md border border-[var(--line)] bg-white/[0.02] px-2.5 py-1.5 text-[11.5px] transition-all duration-700 ${visible ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"}`}
                style={{ transitionDelay: `${PROMPT.length * 28 + 300 + index * 220}ms` }}
              >
                <span className="w-12 shrink-0 font-mono text-[9.5px] uppercase text-[var(--lime)]">{kind}</span>
                <span className="text-[var(--muted)]">{rule}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </SpotlightCard>
  );
}

function RiskCard() {
  const [ref, visible] = useInView<HTMLDivElement>();
  const radius = 46;
  const length = 2 * Math.PI * radius;
  const used = 0.4; // 1.2% of a 3% daily limit
  return (
    <SpotlightCard className="h-full rounded-2xl p-6">
      <div ref={ref} data-visible={visible} className="flex h-full flex-col">
        <div className="flex items-center justify-between">
          <p className="font-mono text-[9.5px] uppercase tracking-[0.18em] text-[var(--dim)]">Risk limits</p>
          <ShieldCheck size={15} className="text-[var(--rose)]" />
        </div>
        <div className="relative mx-auto my-5 h-36 w-36" aria-hidden="true">
          <svg viewBox="0 0 110 110" className="h-full w-full -rotate-90">
            <defs>
              <linearGradient id="risk-gradient" x1="0" x2="1" y1="0" y2="1">
                <stop offset="0%" stopColor="#d4f94a" />
                <stop offset="100%" stopColor="#ff6b81" />
              </linearGradient>
            </defs>
            <circle cx="55" cy="55" r={radius} stroke="rgba(255,255,255,0.07)" strokeWidth="8" fill="none" />
            <circle
              cx="55"
              cy="55"
              r={radius}
              stroke="url(#risk-gradient)"
              strokeWidth="8"
              strokeLinecap="round"
              fill="none"
              className={styles.ringValue}
              style={{ "--length": length, "--offset": length * (1 - used) } as CSSProperties}
            />
          </svg>
          <span className="absolute inset-0 grid place-items-center text-center">
            <span>
              <span className="block text-[26px] font-semibold tracking-tight">1.2<span className="text-[14px] text-[var(--muted)]">%</span></span>
              <span className="block font-mono text-[8.5px] leading-tight text-[var(--dim)]">of a 3%<br />daily limit</span>
            </span>
          </span>
        </div>
        <h3 className="text-[16px] font-semibold tracking-tight">Limits you set, enforced</h3>
        <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--muted)]">
          Risk per trade, a daily loss limit and a cap on open positions for each strategy on your broker, plus approve-each orders and a kill switch.
        </p>
      </div>
    </SpotlightCard>
  );
}

function MarketsCard() {
  const counts = Object.entries(
    INSTRUMENTS.reduce<Record<string, number>>((all, instrument) => ({ ...all, [instrument.assetClass]: (all[instrument.assetClass] ?? 0) + 1 }), {}),
  );
  const most = Math.max(...counts.map(([, count]) => count));
  return (
    <SpotlightCard className="h-full rounded-2xl p-6">
      <div className="flex items-center justify-between">
        <p className="font-mono text-[9.5px] uppercase tracking-[0.18em] text-[var(--dim)]">Markets</p>
        <span className="h-2 w-2 rounded-full bg-[var(--cyan)] shadow-[0_0_12px_var(--cyan)]" />
      </div>
      <p className="mt-4 text-[44px] font-semibold leading-none tracking-[-0.04em]">
        <CountUp value={INSTRUMENTS.length} />
      </p>
      <p className="mt-1 text-[12px] text-[var(--dim)]">markets, one set of rules</p>
      <ul className="mt-6 space-y-2.5">
        {counts.map(([assetClass, count], index) => (
          <Reveal as="li" key={assetClass} delay={index * 90} className="flex items-center gap-3 text-[11.5px]">
            <span className="w-24 shrink-0 text-[var(--muted)]">{(ASSET_CLASS_LABELS as Record<string, string>)[assetClass]}</span>
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.05]">
              <span className="block h-full rounded-full bg-gradient-to-r from-[var(--cyan)] to-[var(--lime)]" style={{ width: `${(count / most) * 100}%` }} />
            </span>
            <span className="w-5 text-right font-mono text-[var(--text)]">{count}</span>
          </Reveal>
        ))}
      </ul>
      <p className="mt-5 text-[12px] leading-relaxed text-[var(--dim)]">Forex, gold and oil, indices, stock and crypto CFDs.</p>
    </SpotlightCard>
  );
}

function BrokersCard() {
  return (
    <SpotlightCard className="h-full overflow-hidden rounded-2xl p-6">
      <div className="flex items-center justify-between">
        <p className="font-mono text-[9.5px] uppercase tracking-[0.18em] text-[var(--dim)]">Connections</p>
        <span className="font-mono text-[11px] text-[var(--lime)]">{BROKER_COUNT} brokers</span>
      </div>
      <div className="relative -mx-6 my-5 space-y-2.5 py-1" aria-hidden="true">
        {BROKER_ROWS.map((row, rowIndex) => (
          <div key={rowIndex} className={`${styles.marquee} overflow-hidden`}>
            <div className={styles.marqueeTrack} data-reverse={rowIndex % 2 === 1} style={{ "--duration": `${46 + rowIndex * 8}s` } as CSSProperties}>
              {[...row, ...row].map((broker, index) => (
                <span key={`${broker}-${index}`} className="mr-2.5 whitespace-nowrap rounded-lg border border-[var(--line-strong)] bg-[var(--panel-2)] px-3 py-2 font-mono text-[11px] text-[var(--muted)]">
                  {broker}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <h3 className="text-[16px] font-semibold tracking-tight">Trade through your broker</h3>
      <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--muted)]">
        OANDA, cTrader, IG and Capital.com, plus MetaTrader 4/5 for Exness, IC Markets, XM, HFM and dozens more, prop firms included. Practice accounts are free; live accounts and MetaTrader are part of Pro. Logins are encrypted.
      </p>
    </SpotlightCard>
  );
}

function PaperToLiveCard() {
  return (
    <SpotlightCard className="h-full rounded-2xl p-6">
      <div className="flex items-center justify-between">
        <p className="font-mono text-[9.5px] uppercase tracking-[0.18em] text-[var(--dim)]">Deployment</p>
        <span className="h-2 w-2 rounded-full bg-[var(--lime)] shadow-[0_0_12px_var(--lime)]" />
      </div>
      <div className="mt-6 rounded-xl border border-[var(--line)] bg-black/40 p-4" aria-hidden="true">
        <div className="flex items-center justify-between gap-3">
          <span>
            <span className="block text-[13px] font-medium">Hourly RSI pullback</span>
            <span className="block font-mono text-[10px] text-[var(--dim)]">EUR/USD · H1</span>
          </span>
          {/* Pixel sizes throughout: the knob's 20px travel must match the track exactly. */}
          <span className={`${styles.switchTrack} relative h-[24px] w-[44px] shrink-0 rounded-full p-[3px]`}>
            <span className={`${styles.switchKnob} block h-[18px] w-[18px] rounded-full bg-white shadow`} />
          </span>
        </div>
        <div className="mt-4 flex items-center justify-between font-mono text-[10px]">
          <span className="text-[var(--muted)]">Paper</span>
          <span className={`${styles.liveLabel} text-[var(--lime)]`}>● Broker</span>
        </div>
      </div>
      <h3 className="mt-6 text-[16px] font-semibold tracking-tight">Paper first, then live</h3>
      <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--muted)]">
        The same rules run on paper and on your account. Edit a running strategy safely: it keeps its rules until you publish the change.
      </p>
    </SpotlightCard>
  );
}

export function Platform() {
  return (
    <section id="platform" className="mx-auto max-w-[1200px] scroll-mt-20 px-5 pt-24 sm:px-8 sm:pt-32">
      <SectionTitle index="02" label="Platform" aside="One workspace to describe, test and run your strategies, built for traders who want rules they can check, not signals they have to trust.">
        Everything a trading desk has. <span className="text-[#6f757e]">None of the overhead.</span>
      </SectionTitle>
      <div className="mt-14 grid gap-4 lg:grid-cols-3">
        <Reveal className="lg:col-span-2"><DescribeCard /></Reveal>
        <Reveal delay={100}><RiskCard /></Reveal>
        <Reveal delay={0}><MarketsCard /></Reveal>
        <Reveal delay={100}><BrokersCard /></Reveal>
        <Reveal delay={200}><PaperToLiveCard /></Reveal>
      </div>
    </section>
  );
}
