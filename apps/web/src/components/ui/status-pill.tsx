import { cn } from "./button";

const TONES = {
  neutral: "border-zinc-700 text-zinc-300",
  info: "border-sky-400/30 text-sky-200",
  positive: "border-emerald-400/30 text-emerald-200",
  warning: "border-amber-400/30 text-amber-200",
  negative: "border-rose-400/30 text-rose-200",
} as const;

export type PillTone = keyof typeof TONES;

/** A small, quiet status label. The dot keeps state readable without colour. */
export function StatusPill({ tone = "neutral", children, dot = true, className }: { tone?: PillTone; children: React.ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded border px-1.5 py-px text-[10px] font-medium", TONES[tone], className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current opacity-80" aria-hidden="true" />}
      {children}
    </span>
  );
}
