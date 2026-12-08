import type { ReactNode } from "react";
import { cn } from "../ui/button";

/** Small formatting helpers shared by the admin console. */
export const day = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—";

export const dateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

export const ago = (iso: string | null | undefined, now = Date.now()) => {
  if (!iso) return "never";
  const minutes = Math.round((now - Date.parse(iso)) / 60_000);
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} days ago`;
};

export const pct = (value: number | null | undefined, digits = 1) => (value === null || value === undefined ? "—" : `${value.toFixed(digits)}%`);
export const rValue = (value: number | null | undefined) => (value === null || value === undefined ? "—" : `${value >= 0 ? "+" : ""}${value.toFixed(2)}R`);
export const num = (value: number | null | undefined, digits = 2) => (value === null || value === undefined || !Number.isFinite(value) ? "—" : value.toFixed(digits));

const NO_END = "9999-12-31";

/** "Pro", "Free Pro until 6 Jan 2027", "Trial until …", "Paid", "Free". */
export function planLabel(user: { planKind: string; compProUntil?: string | null; trialEndsAt?: string | null }) {
  switch (user.planKind) {
    case "paid": return "Pro (paid)";
    case "pro": return "Pro";
    case "comp": return user.compProUntil?.startsWith(NO_END) ? "Free Pro, no end date" : `Free Pro until ${day(user.compProUntil)}`;
    case "trial": return `Trial until ${day(user.trialEndsAt)}`;
    default: return "Free";
  }
}

export function Pill({ tone = "zinc", children }: { tone?: "zinc" | "green" | "amber" | "red" | "brand"; children: ReactNode }) {
  const tones = {
    zinc: "border-zinc-700 text-zinc-300",
    green: "border-emerald-500/40 text-emerald-300",
    amber: "border-amber-500/40 text-amber-300",
    red: "border-rose-500/40 text-rose-300",
    brand: "border-brand-300/40 text-brand-200",
  };
  return <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium", tones[tone])}>{children}</span>;
}

export const STATUS_TONE: Record<string, "green" | "amber" | "red" | "zinc"> = { active: "green", unconfirmed: "amber", disabled: "red", muted: "amber" };

/** A labelled number card. */
export function Stat({ label, value, foot }: { label: string; value: ReactNode; foot?: ReactNode }) {
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/40 p-3">
      <p className="text-[11px] text-zinc-500">{label}</p>
      <p className="mt-1 font-mono text-[20px] font-semibold tabular-nums text-zinc-50">{value}</p>
      {foot && <p className="mt-0.5 text-[10px] text-zinc-500">{foot}</p>}
    </div>
  );
}

export function Section({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-950/30 p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-[13px] font-semibold text-zinc-100">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}
