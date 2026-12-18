import { WaitlistForm } from "../waitlist-form";
import type { CSSProperties } from "react";
import Link from "next/link";
import { ArrowRight, Check, Quote } from "lucide-react";
import { BRAND_NAME } from "@trademind/shared/brand";
import { SERIES_TYPES } from "@trademind/shared/strategy-dsl/schema";
import { INSTRUMENTS } from "@trademind/shared/instruments/registry";
import { EXAMPLE_DESCRIPTIONS } from "@/lib/nl-strategy/examples";
import styles from "./landing.module.css";
import { CorraMark } from "./brand";
import { CountUp, Reveal } from "./motion";
import { SectionTitle } from "./sections";

const BROKER_COUNT = 5;

/** Four true numbers about the product, counted up as they come into view. */
export function Facts() {
  const facts = [
    { value: INSTRUMENTS.length, label: "markets: forex and CFDs" },
    { value: BROKER_COUNT, label: "ways to connect a broker" },
    { value: Array.isArray(SERIES_TYPES) ? SERIES_TYPES.length : Object.keys(SERIES_TYPES).length, label: "indicator building blocks" },
    { value: 0, label: "lines of code to write" },
  ];
  return (
    <section className="border-y border-[var(--line)] bg-white/[0.012]">
      <dl className="mx-auto grid max-w-[1200px] grid-cols-2 gap-y-10 px-5 py-14 sm:px-8 lg:grid-cols-4">
        {facts.map((fact, index) => (
          <Reveal key={fact.label} delay={index * 90}>
            <dd className="text-[clamp(2.4rem,5vw,3.6rem)] font-semibold leading-none tracking-[-0.05em]">
              <CountUp value={fact.value} />
            </dd>
            <dt className="mt-2 text-[12.5px] text-[var(--dim)]">{fact.label}</dt>
          </Reveal>
        ))}
      </dl>
    </section>
  );
}

/** Real plain-English strategies people can start from, drifting past in two rows. */
export function Examples() {
  const half = Math.ceil(EXAMPLE_DESCRIPTIONS.length / 2);
  const rows = [EXAMPLE_DESCRIPTIONS.slice(0, half), EXAMPLE_DESCRIPTIONS.slice(half)];
  return (
    <section id="examples" className="scroll-mt-20 py-24 sm:py-32">
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <SectionTitle index="04" label="Examples" center>
          Built for traders who <span className={`${styles.serif} text-[#c9ccd1]`}>measure</span> everything.
        </SectionTitle>
        <Reveal delay={100}>
          <p className="mx-auto mt-5 max-w-xl text-center text-[14px] leading-relaxed text-[var(--muted)]">
            Every one of these is a strategy you can paste in, turn into rules and test in minutes.
          </p>
        </Reveal>
      </div>
      <div className="mt-14 space-y-4">
        {rows.map((row, rowIndex) => (
          <div key={rowIndex} className={styles.marquee}>
            <div className={styles.marqueeTrack} data-reverse={rowIndex === 1} style={{ "--duration": `${60 + rowIndex * 12}s` } as CSSProperties}>
              {[0, 1].map((copy) => (
                <ul key={copy} className="flex shrink-0 gap-4 pr-4" aria-hidden={copy === 1}>
                  {row.map((text) => (
                    <li key={text} className={`${styles.card} w-[22rem] shrink-0 rounded-2xl p-5 sm:w-[26rem]`}>
                      <Quote size={16} className="text-[var(--lime)]" />
                      <p className="mt-3 text-[13.5px] leading-relaxed text-[#c9ccd1]">{text}</p>
                      <p className="mt-4 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--dim)]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[var(--lime)]" /> Ready to test
                      </p>
                    </li>
                  ))}
                </ul>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function FinalCall({ signupOpen }: { signupOpen: boolean }) {
  return (
    <section className="px-4 pb-24 sm:px-8 sm:pb-32">
      <div className="relative mx-auto max-w-[1200px] overflow-hidden rounded-[28px] border border-[var(--line)] bg-[var(--panel)] px-5 pb-24 pt-20 text-center sm:pt-24">
        <div className={`${styles.aurora} pointer-events-none absolute inset-x-[-10%] bottom-[-35%] h-[80%]`} />
        <div className={`${styles.dotGrid} pointer-events-none absolute inset-0`} />
        <div className="relative">
          <Reveal>
            <p className={styles.eyebrow}>/ {signupOpen ? "Start free — no card required" : "Registration opens soon"}</p>
          </Reveal>
          <Reveal delay={100}>
            <h2 className={`${styles.display} mx-auto mt-6 max-w-[16ch] text-[clamp(2.4rem,7vw,5.2rem)]`}>
              Your next strategy is
              <span className="relative block pb-2">
                <span className={`${styles.serif} ${styles.gradientText}`}>one sentence away.</span>
                <span className={`${styles.underlineGlow} pointer-events-none absolute inset-x-[12%] bottom-0 h-6`} />
              </span>
            </h2>
          </Reveal>
          <div className={`${styles.beam} pointer-events-none mx-auto mt-2 h-px w-full max-w-4xl`} />
          <Reveal delay={200}>
            <p className="mx-auto mt-8 max-w-md text-[14px] leading-relaxed text-[var(--muted)]">
              Free to describe, test and paper trade. Connect your broker when your strategy has earned it.
            </p>
            {signupOpen ? (
              <Link
                href="/signup"
                className={`${styles.primaryButton} mt-8 inline-flex h-12 items-center gap-3 rounded-full pl-6 pr-1.5 text-[14px] font-semibold`}
              >
                Create your free account
                <span className={`${styles.arrow} grid h-9 w-9 place-items-center rounded-full bg-[#0b0d07] text-[var(--lime)]`}>
                  <ArrowRight size={16} />
                </span>
              </Link>
            ) : (
              <div id="waitlist">
                <WaitlistForm className="mt-8" />
                <p className="mt-3 text-[12.5px] text-[var(--dim)]">Already have an account? <Link href="/login" className="underline">Sign in</Link></p>
              </div>
            )}
            <ul className="mt-7 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[12px] text-[var(--dim)]">
              {["Paper trading included", "Broker logins encrypted", "You approve every order, or set limits"].map((item) => (
                <li key={item} className="flex items-center gap-1.5"><Check size={13} className="text-[var(--lime)]" /> {item}</li>
              ))}
            </ul>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

export function LandingFooter({ signupOpen }: { signupOpen: boolean }) {
  const columns = [
    { title: "Product", links: [["How it works", "/#how-it-works"], ["Platform", "/#platform"], ["Example result", "/#example"], ["Ideas to start from", "/#examples"], ["Pricing", "/pricing"]] },
    { title: "Account", links: [["Sign in", "/login"], ...(signupOpen ? [["Create account", "/signup"]] : []), ["Forgot password", "/forgot-password"]] },
    { title: "Legal", links: [["Terms", "/terms"], ["Privacy", "/privacy"]] },
  ];
  return (
    <footer className="relative overflow-hidden border-t border-[var(--line)]">
      <div className="mx-auto grid max-w-[1200px] gap-10 px-5 pt-16 sm:px-8 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div>
          <span className="flex items-center gap-2.5">
            <CorraMark />
            <span className="text-[15px] font-semibold tracking-tight">corra<span className="font-normal text-[var(--muted)]">trade</span></span>
          </span>
          <p className="mt-4 max-w-xs text-[13px] leading-relaxed text-[var(--dim)]">
            Describe, test and run trading strategies, with rules you can read and limits you set.
          </p>
        </div>
        {columns.map((column) => (
          <nav key={column.title} aria-label={column.title}>
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--dim)]">{column.title}</p>
            <ul className="mt-4 space-y-2.5 text-[13px]">
              {column.links.map(([label, href]) => (
                <li key={href}>
                  <Link href={href} className="text-[var(--muted)] transition-colors hover:text-[var(--text)]">{label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="mx-auto mt-14 flex max-w-[1200px] flex-col gap-3 border-t border-[var(--line)] px-5 py-6 text-[11.5px] leading-relaxed text-[var(--dim)] sm:px-8 md:flex-row md:justify-between">
        <span>© {new Date().getFullYear()} {BRAND_NAME}</span>
        <span className="max-w-2xl md:text-right">
          Trading involves substantial risk of loss. Test results describe the past and do not guarantee future results. CorraTrade is
          not financial advice.
        </span>
      </div>
      <p className={`${styles.wordmark} pointer-events-none select-none text-center text-[clamp(7rem,28vw,24rem)] font-semibold`} aria-hidden="true">
        corra
      </p>
    </footer>
  );
}
