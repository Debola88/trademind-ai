"use client";

import { useState } from "react";
import { cn } from "../ui/button";

export type BrokerLimits = {
  approval: "approve_each" | "auto";
  maxRiskPercent: number;
  maxDailyLossPercent: number;
  maxOpenPositions: number;
  maxPerMarket: number;
  maxLeverage: number;
};

export const DEFAULT_BROKER_LIMITS: BrokerLimits = { approval: "approve_each", maxRiskPercent: 1, maxDailyLossPercent: 3, maxOpenPositions: 2, maxPerMarket: 1, maxLeverage: 10 };

/**
 * A number box that lets the user type freely (an empty box, "0." on the way
 * to "0.5") and only keeps in-range values; on leaving it snaps into range.
 */
function NumberSetting({ label, value, min, max, step, onChange, suffix }: { label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void; suffix?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (next: number) => Math.min(max, Math.max(min, next));
  return (
    <label className="flex h-full min-w-0 flex-col justify-between text-[11px] leading-4 text-zinc-400">
      {label}
      <span className="mt-1 flex items-center gap-1.5">
        <input
          type="number"
          inputMode={step < 1 ? "decimal" : "numeric"}
          value={draft ?? String(value)}
          min={min}
          max={max}
          step={step}
          onChange={(event) => {
            const text = event.target.value;
            setDraft(text);
            const parsed = Number(text);
            if (text.trim() !== "" && Number.isFinite(parsed) && parsed >= min && parsed <= max) onChange(parsed);
          }}
          onBlur={() => {
            if (draft === null) return;
            const parsed = Number(draft);
            onChange(clamp(draft.trim() === "" || !Number.isFinite(parsed) ? value : parsed));
            setDraft(null);
          }}
          className="h-8 w-full min-w-0 rounded-md border border-zinc-700 bg-zinc-950/80 px-2 text-right font-mono text-xs text-zinc-100 tabular-nums"
        />
        {suffix && <span className="text-zinc-500">{suffix}</span>}
      </span>
    </label>
  );
}

/** How a broker-mode strategy places orders, and the limits it keeps to. Used when starting and when editing. */
export function LimitsFields({ value, onChange, disabled = false }: { value: BrokerLimits; onChange: (next: BrokerLimits) => void; disabled?: boolean }) {
  const set = (patch: Partial<BrokerLimits>) => onChange({ ...value, ...patch });
  return (
    <fieldset className="min-w-0 space-y-3" disabled={disabled}>
      <legend className="sr-only">Broker limits</legend>
      <fieldset className="grid min-w-0 gap-2 sm:grid-cols-2">
        <legend className="mb-1 text-[11px] text-zinc-400">Placing orders</legend>
        {([
          ["approve_each", "Ask me each time", "You get a notification and approve or reject before the order is sent."],
          ["auto", "Automatically", "Orders are sent as soon as a signal appears, within the limits below."],
        ] as const).map(([id, title, body]) => (
          <label key={id} className={cn("flex cursor-pointer gap-2 rounded-md border p-2.5 text-[11px]", value.approval === id ? "border-brand-300/50" : "border-zinc-800")}>
            <input type="radio" checked={value.approval === id} onChange={() => set({ approval: id })} className="mt-0.5 accent-brand-300" />
            <span><span className="block text-zinc-100">{title}</span><span className="text-zinc-500">{body}</span></span>
          </label>
        ))}
      </fieldset>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <NumberSetting label="Max risk per trade" value={value.maxRiskPercent} min={0.1} max={5} step={0.1} suffix="%" onChange={(next) => set({ maxRiskPercent: next })} />
        <NumberSetting label="Max loss per day" value={value.maxDailyLossPercent} min={0.5} max={20} step={0.5} suffix="%" onChange={(next) => set({ maxDailyLossPercent: next })} />
        <NumberSetting
          label="Max open positions"
          value={value.maxOpenPositions}
          min={1}
          max={20}
          step={1}
          onChange={(next) => {
            const maxOpenPositions = Math.round(next);
            set({ maxOpenPositions, maxPerMarket: Math.min(value.maxPerMarket, maxOpenPositions) });
          }}
        />
        <NumberSetting label="Max per market" value={value.maxPerMarket} min={1} max={value.maxOpenPositions} step={1} onChange={(next) => set({ maxPerMarket: Math.round(next) })} />
        <NumberSetting label="Max leverage" value={value.maxLeverage} min={1} max={100} step={1} suffix=":1" onChange={(next) => set({ maxLeverage: next })} />
      </div>
      {value.maxPerMarket > 1 && (
        <p className="text-[11px] leading-4 text-amber-200">
          The strategy was tested holding one trade per market. With {value.maxPerMarket}, repeat signals on the same market add trades on the same move, so one reversal can hit them all at once, up to {value.maxPerMarket}× the risk per trade.
        </p>
      )}
    </fieldset>
  );
}
