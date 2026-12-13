"use client";

import { useRef, type CSSProperties } from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight, Check } from "lucide-react";
import styles from "./landing.module.css";
import { prefersReducedMotion, Words } from "./motion";
import { StrategyCanvas } from "./strategy-canvas";

export function Hero({ signupOpen }: { signupOpen: boolean }) {
  const ref = useRef<HTMLElement>(null);

  // The spotlight and the product picture's tilt follow the pointer.
  function onPointerMove(event: React.PointerEvent<HTMLElement>) {
    if (prefersReducedMotion() || event.pointerType !== "mouse") return;
    const box = ref.current!.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    ref.current!.style.setProperty("--x", `${x * 100}%`);
    ref.current!.style.setProperty("--y", `${y * 100}%`);
    ref.current!.style.setProperty("--tilt-y", `${(x - 0.5) * 6}deg`);
    ref.current!.style.setProperty("--tilt-x", `${8 - (y - 0.5) * 6}deg`);
  }

  // What the visitor can rely on: the free-plan points while sign-up is open,
  // otherwise what the product guarantees (no promise they cannot act on yet).
  const assurances = signupOpen
    ? ["Free plan", "No card required", "Paper trading included"]
    : ["Costs included in every test", "Paper trading first", "Your broker, your limits"];

  return (
    // Exactly one screen tall: the first view says what CorraTrade is, nothing gets cut in half.
    <section ref={ref} onPointerMove={onPointerMove} className="relative isolate flex min-h-[100svh] flex-col overflow-hidden pb-14 pt-24 sm:pt-28" aria-labelledby="hero-title">
      <div className={`${styles.heroGlow} pointer-events-none absolute inset-[-10%] -z-10`} />
      <div className={`${styles.dotGrid} pointer-events-none absolute inset-0 -z-10`} />
      <div className={`${styles.spotlight} pointer-events-none absolute inset-0 -z-10`} />

      <div className="mx-auto my-auto w-full max-w-[1200px] px-5 text-center sm:px-8">
        <p className={`${styles.badge} ${styles.enter} inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-white/[0.03] px-3 py-1 text-[12px] text-[var(--muted)]`}>
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--lime)] shadow-[0_0_10px_var(--lime)]" aria-hidden="true" />
          Strategy testing for forex &amp; CFD traders
        </p>

        <h1 id="hero-title" className={`${styles.display} mx-auto mt-7 max-w-[24ch] text-balance text-[clamp(2.4rem,6.6vw,5.2rem)]`}>
          <span className="block">
            <Words text="Prove your trading strategy" start={120} />
          </span>
          <span className="block text-[#8e939b]">
            <Words text="before you risk" start={480} />
            <span className={styles.word} style={{ "--delay": "660ms" } as CSSProperties}>
              <span className={`${styles.serif} ${styles.gradientText} pr-[0.08em]`}>real money.</span>
            </span>
          </span>
        </h1>

        <p className={`${styles.enter} mx-auto mt-6 max-w-[42rem] text-[clamp(0.98rem,1.6vw,1.12rem)] leading-relaxed text-[var(--muted)]`} style={{ "--delay": "780ms" } as CSSProperties}>
          Describe how you trade in plain English or build it rule by rule. CorraTrade tests it on years of real prices with
          spread, slippage and commission included, then runs it on paper or through your own broker, within limits you set.
        </p>

        <div className={`${styles.enter} mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row`} style={{ "--delay": "880ms" } as CSSProperties}>
          <Link
            href={signupOpen ? "/signup" : "/login"}
            className={`${styles.primaryButton} inline-flex h-12 items-center gap-3 rounded-full pl-6 pr-1.5 text-[14px] font-semibold`}
          >
            {signupOpen ? "Start building — it's free" : "Sign in to your workspace"}
            <span className={`${styles.arrow} grid h-9 w-9 place-items-center rounded-full bg-[#0b0d07] text-[var(--lime)]`}>
              <ArrowRight size={16} />
            </span>
          </Link>
          <a
            href="#how-it-works"
            className="inline-flex h-12 items-center gap-3 rounded-full border border-[var(--line-strong)] bg-white/[0.03] pl-1.5 pr-5 text-[14px] text-[var(--text)] transition-colors hover:bg-white/[0.06]"
          >
            <span className="grid h-9 w-9 place-items-center rounded-full bg-white/[0.06]"><ArrowDown size={15} /></span>
            See how it works
          </a>
        </div>

        {!signupOpen && (
          <p className={`${styles.enter} mt-4 text-[12.5px] text-[var(--muted)]`} style={{ "--delay": "940ms" } as CSSProperties}>
            Registration opens soon. Existing members can sign in.
          </p>
        )}
        <ul className={`${styles.enter} mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[12px] text-[var(--dim)]`} style={{ "--delay": "980ms" } as CSSProperties}>
          {assurances.map((item) => (
            <li key={item} className="flex items-center gap-1.5"><Check size={13} className="text-[var(--lime)]" /> {item}</li>
          ))}
        </ul>
      </div>

      {/* A quiet cue that there is more below the first screen. */}
      <a href="#preview" className="absolute inset-x-0 bottom-5 mx-auto flex w-fit flex-col items-center gap-1 text-[10.5px] uppercase tracking-[0.2em] text-[var(--dim)] transition-colors hover:text-[var(--text)]">
        See it in action
        <ArrowDown size={14} className="motion-safe:animate-bounce" aria-hidden="true" />
      </a>
    </section>
  );
}

/** The product itself, right after the first screen: a strategy as rules, and its test verdict. */
export function ProductPreview() {
  return (
    <section id="preview" aria-label="What CorraTrade looks like" className="mx-auto max-w-[1100px] scroll-mt-24 px-4 pb-16 sm:px-8 sm:pb-24">
      <StrategyCanvas />
    </section>
  );
}
