"use client";

import Link from "next/link";
import { Layers } from "lucide-react";
import { OFFICIAL_FOCUS } from "@/lib/client/use-strategy-focus";
import { useAppData } from "@/components/shell/app-data";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const MODE = { paper: "Forward test", signals: "Signals", broker: "Broker" } as const;

/**
 * "Strategy: [ … ▾ ]" at the top of Overview, Technical Signals and Market
 * Analysis: the pages show whichever strategy is chosen here.
 */
export function FocusSwitcher({ hint = true }: { hint?: boolean } = {}) {
  const { strategyFocus } = useAppData();
  const { focus, running, choose } = strategyFocus;
  if (!focus) return <div className="h-11 animate-pulse rounded-xl bg-zinc-900/60" aria-label="Loading strategies" />;
  const value = focus.kind === "official" ? OFFICIAL_FOCUS : focus.deployment.id;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-zinc-800 bg-zinc-950/60 px-3 py-2">
      <span className="flex items-center gap-1.5 text-[11px] text-zinc-500">
        <Layers size={13} aria-hidden="true" /> Showing
      </span>
      <Select value={value} onValueChange={choose}>
        <SelectTrigger className="h-8 w-auto min-w-56 max-w-full text-[12px]" aria-label="Strategy shown on these pages">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {running.map((deployment) => (
            <SelectItem key={deployment.id} value={deployment.id}>
              {deployment.name} · {deployment.status === "paused" ? "Paused" : MODE[deployment.mode]}
            </SelectItem>
          ))}
          <SelectItem value={OFFICIAL_FOCUS}>CorraTrade official strategy (reference)</SelectItem>
        </SelectContent>
      </Select>
      {running.length === 0 && hint ? (
        <span className="text-[11px] text-zinc-500">
          You are not running a strategy yet. <Link href="/strategies" className="text-brand-300 hover:underline">Forward test one of yours</Link> to see it here.
        </span>
      ) : focus.kind === "deployment" ? (
        <span className="font-mono text-[11px] text-zinc-500">
          {focus.deployment.instruments.join(" · ")} · {focus.deployment.entryTimeframe} entries
        </span>
      ) : running.length > 0 ? (
        <span className="text-[11px] text-zinc-500">
          Reference view: CorraTrade&apos;s official strategy on stored market data. Your strategies&apos; health and signals are at the bottom of this page.
        </span>
      ) : null}
    </div>
  );
}
