"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight, Check } from "lucide-react";
import styles from "./landing.module.css";
import { CorraMark } from "./brand";
import { prefersReducedMotion, Words } from "./motion";
import { StrategyCanvas } from "./strategy-canvas";

const NAV = [
  ["How it works", "#how-it-works"],
  ["Platform", "#platform"],
  ["Testing", "#testing"],
  ["Examples", "#examples"],
] as const;

/** The section currently in view, for the navbar's marker. */
function useActiveSection(ids: readonly string[]) {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) setActive(entry.target.id);
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    for (const id of ids) {
      const element = document.getElementById(id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [ids]);
  return active;
}

const SECTION_IDS = NAV.map(([, href]) => href.slice(1));

/**
 * A floating glass navbar. On wide screens a soft highlight follows the pointer
 * across the links and the section in view is marked; on phones a menu button
 * opens the links in a panel.
 */
export function Nav({ signupOpen }: { signupOpen: boolean }) {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [hover, setHover] = useState<{ left: number; width: number } | null>(null);
  const active = useActiveSection(SECTION_IDS);
  const links = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 12);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  // The phone menu closes on Escape and when the window grows past phone width.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setMenuOpen(false);
    const wide = window.matchMedia("(min-width: 768px)");
    const onWide = () => wide.matches && setMenuOpen(false);
    window.addEventListener("keydown", onKey);
    wide.addEventListener("change", onWide);
    return () => {
      window.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onWide);
    };
  }, [menuOpen]);

  const primary = signupOpen ? { href: "/signup", label: "Start free" } : { href: "/login", label: "Sign in" };

  return (
    <header className="fixed inset-x-0 top-0 z-50 px-3 pt-3 sm:px-5">
      <div
        data-scrolled={scrolled || menuOpen}
        className={`${styles.navPill} mx-auto flex h-14 max-w-[1120px] items-center gap-4 rounded-full border border-white/[0.08] pl-3 pr-2 transition-all duration-500 sm:pl-4`}
      >
        <Link href="/" className="flex items-center gap-2.5" aria-label="CorraTrade home" onClick={() => setMenuOpen(false)}>
          <CorraMark />
          <span className="text-[15px] font-semibold tracking-tight">corra<span className="font-normal text-[var(--muted)]">trade</span></span>
        </Link>

        <div ref={links} className="relative mx-auto hidden items-center md:flex" onPointerLeave={() => setHover(null)}>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 rounded-full bg-white/[0.07] transition-all duration-300 ease-out"
            style={{ left: hover?.left ?? 0, width: hover?.width ?? 0, opacity: hover ? 1 : 0 }}
          />
          <nav className="flex items-center" aria-label="Sections">
            {NAV.map(([label, href]) => {
              const current = active === href.slice(1);
              return (
                <a
                  key={href}
                  href={href}
                  aria-current={current ? "true" : undefined}
                  onPointerEnter={(event) => {
                    const box = event.currentTarget.getBoundingClientRect();
                    const parent = links.current!.getBoundingClientRect();
                    setHover({ left: box.left - parent.left, width: box.width });
                  }}
                  className={`relative z-10 flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] transition-colors ${current ? "text-[var(--text)]" : "text-[var(--muted)] hover:text-[var(--text)]"}`}
                >
                  <span className={`h-1 w-1 rounded-full bg-[var(--lime)] transition-all duration-300 ${current ? "scale-100 opacity-100" : "scale-0 opacity-0"}`} />
                  {label}
                </a>
              );
            })}
          </nav>
        </div>

        <div className="ml-auto flex items-center gap-1.5 md:ml-0">
          {signupOpen && (
            <Link href="/login" className="hidden rounded-full px-3.5 py-2 text-[13px] text-[var(--muted)] transition-colors hover:text-[var(--text)] sm:inline-flex">
              Sign in
            </Link>
          )}
          <Link
            href={primary.href}
            className="hidden h-10 items-center gap-1.5 rounded-full bg-[var(--lime)] px-4 text-[13px] font-semibold text-[#0b0d07] shadow-[0_8px_30px_-10px_var(--lime)] transition-transform hover:-translate-y-px sm:inline-flex"
          >
            {primary.label} <ArrowRight size={14} />
          </Link>
          <button
            type="button"
            className="relative grid h-10 w-10 place-items-center rounded-full border border-white/10 bg-white/[0.04] md:hidden"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            aria-controls="site-menu"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span className={`absolute h-[1.5px] w-4 rounded-full bg-[var(--text)] transition-transform duration-300 ${menuOpen ? "rotate-45" : "-translate-y-[3.5px]"}`} />
            <span className={`absolute h-[1.5px] w-4 rounded-full bg-[var(--text)] transition-transform duration-300 ${menuOpen ? "-rotate-45" : "translate-y-[3.5px]"}`} />
          </button>
        </div>
      </div>

      <div
        id="site-menu"
        hidden={!menuOpen}
        className={`${styles.menuPanel} mx-auto mt-2 max-w-[1120px] overflow-hidden rounded-3xl border border-white/[0.08] p-2 md:hidden`}
      >
        <nav aria-label="Sections">
          {NAV.map(([label, href], index) => (
            <a
              key={href}
              href={href}
              onClick={() => setMenuOpen(false)}
              className={`${styles.menuItem} flex items-center justify-between rounded-2xl px-4 py-3.5 text-[17px] font-medium tracking-tight text-[var(--text)] hover:bg-white/[0.05]`}
              style={{ "--delay": `${index * 55}ms` } as CSSProperties}
            >
              {label}
              <ArrowRight size={16} className="text-[var(--dim)]" />
            </a>
          ))}
        </nav>
        <div className={`${styles.menuItem} mt-2 grid gap-2 border-t border-white/[0.06] p-2 pt-4`} style={{ "--delay": `${NAV.length * 55}ms` } as CSSProperties}>
          <Link href={primary.href} className="flex h-12 items-center justify-center gap-2 rounded-full bg-[var(--lime)] text-[14px] font-semibold text-[#0b0d07]">
            {primary.label} <ArrowRight size={15} />
          </Link>
          {signupOpen && (
            <Link href="/login" className="flex h-12 items-center justify-center rounded-full border border-white/10 text-[14px] text-[var(--text)]">
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}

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
