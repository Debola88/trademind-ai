import type { CSSProperties, ReactNode } from "react";
import { FlaskConical, MessageSquareText, Radio } from "lucide-react";
import styles from "./landing.module.css";
import { Reveal, SpotlightCard } from "./motion";

/** The small mono label and big headline that open each section. */
export function SectionTitle({ index, label, children, aside, center = false }: { index: string; label: string; children: ReactNode; aside?: ReactNode; center?: boolean }) {
  const heading = `${styles.display} mt-4 max-w-[22ch] text-balance text-[clamp(2rem,4.6vw,3.4rem)]`;
  if (center) {
    return (
      <Reveal className="text-center">
        <p className={styles.eyebrow}>/ {index} — {label}</p>
        <h2 className={`${heading} mx-auto`}>{children}</h2>
      </Reveal>
    );
  }
  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
      <Reveal>
        <p className={styles.eyebrow}>/ {index} — {label}</p>
        <h2 className={heading}>{children}</h2>
      </Reveal>
      {aside && (
        <Reveal delay={120} className="max-w-[22rem] text-[14px] leading-relaxed text-[var(--muted)]">
          {aside}
        </Reveal>
      )}
    </div>
  );
}

const STEPS = [
  {
    number: "01",
    icon: MessageSquareText,
    title: "Describe",
    body: "Write how you trade the way you would explain it to a friend, answer six questions, or build it block by block. Every rule is shown back to you in plain words.",
    picture: "describe",
  },
  {
    number: "02",
    icon: FlaskConical,
    title: "Test",
    body: "Walk-forward testing on price history the rules were never tuned on, with spread, slippage and commission taken out of every trade. You get a plain pass or fail.",
    picture: "test",
  },
  {
    number: "03",
    icon: Radio,
    title: "Run",
    body: "Run it on paper first, then on your own broker account: approve each order or let it trade within your limits. A kill switch stops everything at once.",
    picture: "run",
  },
] as const;

function StepPicture({ kind }: { kind: (typeof STEPS)[number]["picture"] }) {
  if (kind === "describe") {
    return (
      <div className={`${styles.dotGrid} flex h-full flex-col justify-center gap-2 px-4 [mask-image:none]`}>
        {[
          ["RSI(14) < 30", "border-[var(--cyan)]/40 bg-[var(--cyan)]/10 text-[var(--cyan)]", 0],
          ["AND daily trend = up", "ml-5 border-[var(--violet)]/40 bg-[var(--violet)]/10 text-[#b9b0ff]", 600],
          ["→ BUY · risk 1%", "ml-10 border-[var(--lime)]/40 bg-[var(--lime)]/10 text-[var(--lime)]", 1200],
        ].map(([text, tone, delay]) => (
          <span key={text as string} className={`${styles.ruleBlock} w-fit rounded-md border px-2.5 py-1.5 font-mono text-[11px] ${tone}`} style={{ "--delay": `${delay}ms` } as CSSProperties}>
            {text}
          </span>
        ))}
      </div>
    );
  }
  if (kind === "test") {
    // Grey bars: history the rules were shaped on. Lime: the unseen windows they are judged on.
    const heights = [70, 38, 30, 46, 62, 74, 52, 80, 44, 64, 92, 34, 50, 66, 90];
    return (
      <div className="flex h-full items-end justify-center gap-[5px] px-4 pb-4 pt-6">
        {heights.map((height, index) => (
          <span
            key={index}
            className={`${styles.bar} w-[7px] rounded-t-sm ${index >= 10 ? "bg-[var(--lime)]" : "bg-white/15"}`}
            style={{ height: `${height}%`, "--delay": `${index * 70}ms` } as CSSProperties}
          />
        ))}
      </div>
    );
  }
  return (
    <div className="relative grid h-full place-items-center">
      <span className="absolute right-3 top-3 rounded border border-[var(--lime)]/30 px-1.5 py-px font-mono text-[9px] tracking-wider text-[var(--lime)]">LIVE</span>
      <span className={`${styles.beacon} relative grid h-12 w-12 place-items-center rounded-full bg-[var(--lime)] text-[#0b0d07] shadow-[0_0_40px_-4px_var(--lime)]`}>
        <Radio size={20} />
      </span>
    </div>
  );
}

export function Workflow() {
  return (
    <section id="how-it-works" className="mx-auto max-w-[1200px] scroll-mt-20 px-5 pt-24 sm:px-8 sm:pt-32">
      <SectionTitle index="01" label="Workflow">
        From a hunch to a <span className={`${styles.serif} text-[#c9ccd1]`}>tested, disciplined</span> system in three moves.
      </SectionTitle>
      <div className="mt-14 grid gap-4 md:grid-cols-3">
        {STEPS.map((step, index) => (
          <Reveal key={step.number} delay={index * 120}>
            <SpotlightCard className="flex h-full flex-col rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <span className="grid h-9 w-9 place-items-center rounded-lg border border-[var(--line)] bg-black/40 font-mono text-[12px] text-[var(--lime)]">{step.number}</span>
                <step.icon size={16} className="text-[var(--dim)]" />
              </div>
              <div className="mt-5 h-36 overflow-hidden rounded-xl border border-[var(--line)] bg-black/35">
                <StepPicture kind={step.picture} />
              </div>
              <h3 className="mt-5 text-[18px] font-semibold tracking-tight">{step.title}</h3>
              <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--muted)]">{step.body}</p>
            </SpotlightCard>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
