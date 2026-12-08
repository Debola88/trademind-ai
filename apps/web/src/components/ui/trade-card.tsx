import type { ReactNode } from "react";
import { cn } from "./button";

export type TradeCardField = { label: string; value: ReactNode; tone?: "up" | "down" };

/**
 * One trade as a card, for phone screens where a wide table would scroll
 * sideways: market and side on top, the numbers in two columns, then the
 * result and any actions.
 */
export function TradeCard({
  market,
  side,
  status,
  fields,
  result,
  actions,
  children,
}: {
  market: string;
  side: "long" | "short";
  status?: ReactNode;
  fields: TradeCardField[];
  result?: TradeCardField;
  actions?: ReactNode;
  /** Extra content under the card, such as an opened chart. */
  children?: ReactNode;
}) {
  return (
    <li className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-3.5">
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2">
          <strong className="truncate font-mono text-[13px] text-zinc-50">{market}</strong>
          <span
            className={cn(
              "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold",
              side === "long" ? "bg-emerald-400/10 text-emerald-300" : "bg-rose-400/10 text-rose-300",
            )}
          >
            {side === "long" ? "▲ Long" : "▼ Short"}
          </span>
        </span>
        {status && <span className="shrink-0 text-[10.5px] text-zinc-400">{status}</span>}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
        {fields.map((field) => (
          <div key={field.label} className="min-w-0">
            <dt className="text-[10px] text-zinc-500">{field.label}</dt>
            <dd className={cn("break-words font-mono text-[12px] tabular-nums text-zinc-200", field.tone === "up" && "text-emerald-300", field.tone === "down" && "text-rose-300")}>{field.value}</dd>
          </div>
        ))}
      </dl>
      {(result || actions) && (
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          {result ? (
            <span className="min-w-0">
              <span className="block text-[10px] text-zinc-500">{result.label}</span>
              <span className={cn("font-mono text-[14px] font-semibold tabular-nums", result.tone === "up" ? "text-emerald-300" : result.tone === "down" ? "text-rose-300" : "text-zinc-100")}>{result.value}</span>
            </span>
          ) : (
            <span />
          )}
          {actions && <span className="flex shrink-0 items-center gap-3">{actions}</span>}
        </div>
      )}
      {children}
    </li>
  );
}
