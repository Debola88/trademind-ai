"use client";

import Link from "next/link";
import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import type { ChallengeState, ChallengeSetup } from "@trademind/shared/prop/guard";
import { FREE_PROP_RULESET_ID, PROP_RULESETS } from "@trademind/shared/prop/rulesets";
import type { DeploymentChange } from "@/lib/client/strategies-api";
import { Button } from "../ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { cx } from "../pages/shared";

const fmt = (value: number) => `${value >= 0 ? "" : "−"}${Math.abs(Math.round(value * 100) / 100)}%`;

function Meter({ label, value, max, tone, note }: { label: string; value: number; max: number; tone: "good" | "risk"; note: string }) {
  const share = Math.max(0, Math.min(100, (value / max) * 100));
  const color = tone === "good" ? "bg-emerald-400" : share >= 80 ? "bg-rose-400" : share >= 50 ? "bg-amber-400" : "bg-sky-400";
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-[11px]">
        <span className="text-zinc-400">{label}</span>
        <span className="tabular-nums text-zinc-200">{note}</span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-zinc-800">
        <div className={cx("h-full rounded-full", color)} style={{ width: `${share}%` }} />
      </div>
    </div>
  );
}

/** How the challenge is going, in a few bars. Used on the strategy detail and the dashboard. */
export function ChallengeMeters({ state, compact = false }: { state: ChallengeState; compact?: boolean }) {
  const daysNeeded = Math.max(state.minTradingDays, state.minProfitableDays);
  return (
    <div className={cx("grid gap-3", !compact && "sm:grid-cols-2")}>
      <Meter label={`Profit toward the ${state.phaseName} target`} value={Math.max(0, state.profitPct)} max={state.targetPct} tone="good" note={`${fmt(state.profitPct)} of +${state.targetPct}%`} />
      <Meter label="Lost today (daily limit)" value={state.lossTodayPct} max={state.dailyLimitPct} tone="risk" note={`${fmt(state.lossTodayPct)} of ${state.dailyLimitPct}%`} />
      {/* How much of the max-loss allowance is used: the distance to the firm's floor (which may trail the best balance). */}
      <Meter label={`Max loss used${state.floorPct > -state.maxLossPct ? " (trailing)" : ""}`} value={Math.max(0, state.maxLossPct - (state.profitPct - state.floorPct))} max={state.maxLossPct} tone="risk" note={`${fmt(Math.max(0, state.profitPct - state.floorPct))} left before the limit`} />
      {daysNeeded > 0 && (
        <Meter
          label={state.minProfitableDays ? "Profitable days" : "Trading days"}
          value={state.minProfitableDays ? state.profitableDays : state.tradedDays}
          max={daysNeeded}
          tone="good"
          note={`${state.minProfitableDays ? state.profitableDays : state.tradedDays} (${daysNeeded} needed)`}
        />
      )}
    </div>
  );
}

/**
 * Challenge Guard on a running strategy: start it (Pro), see progress, move to
 * the next phase, or turn it off.
 */
export function PropProgress({
  mode,
  setup,
  state,
  access,
  busy,
  onChange,
}: {
  mode: "signals" | "paper" | "broker";
  setup: ChallengeSetup | null;
  state: ChallengeState | null;
  access: "basic" | "full";
  busy: boolean;
  onChange: (change: DeploymentChange) => void;
}) {
  const [rulesetId, setRulesetId] = useState(FREE_PROP_RULESET_ID);
  const [confirmOff, setConfirmOff] = useState(false);

  if (!setup) {
    return (
      <section className="mt-3 rounded-lg border border-zinc-800 p-3" aria-label="Challenge Guard">
        <p className="flex items-center gap-2 text-[12px] font-medium text-zinc-200">
          <ShieldCheck size={14} className="text-brand-300" aria-hidden /> Running a prop-firm challenge?
        </p>
        <p className="mt-1 text-[11px] leading-5 text-zinc-400">
          Challenge Guard follows the firm&apos;s rules for you: it skips trades that could break today&apos;s loss limit, pauses the strategy before the
          max loss, and stops it once the profit target is reached.
        </p>
        {access !== "full" ? (
          <Link href="/billing" className="mt-2 inline-block rounded-md bg-brand-300 px-3 py-1.5 text-[12px] font-semibold text-zinc-950 hover:bg-brand-200">Upgrade to Pro</Link>
        ) : mode === "signals" ? (
          <p className="mt-2 text-[11px] text-amber-300">Switch to paper trading or a broker account to use it: signals only places no trades.</p>
        ) : (
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
            <Select value={rulesetId} onValueChange={setRulesetId}>
              <SelectTrigger className="input-control sm:max-w-64"><SelectValue /></SelectTrigger>
              <SelectContent>
                {/* Futures firms are simulator only: CorraTrade cannot trade those accounts. */}
                {PROP_RULESETS.filter((item) => !item.venue).map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button size="sm" disabled={busy} onClick={() => onChange({ action: "set_prop_challenge", rulesetId })}>Start Challenge Guard</Button>
          </div>
        )}
      </section>
    );
  }

  const last = setup.phaseIndex + 1 >= setup.ruleset.phases.length;
  return (
    <section className="mt-3 rounded-lg border border-brand-300/25 bg-brand-300/5 p-3" aria-label="Challenge Guard">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-[12px] font-medium text-zinc-100">
          <ShieldCheck size={14} className="text-brand-300" aria-hidden /> {setup.ruleset.name} · {state?.phaseName ?? setup.ruleset.phases[setup.phaseIndex].name}
        </p>
        <span className="text-[11px] text-zinc-400">Guard acts at {setup.bufferPct}% of each limit · {setup.riskPct}% risk per trade</span>
      </div>
      {state ? (
        <div className="mt-3">
          {state.breached && <p className="mb-2 text-[12px] text-rose-300">Closed trades have reached a firm limit. Check the account with the firm.</p>}
          {state.targetReached && !state.breached && (
            <p className="mb-2 text-[12px] text-emerald-300">
              Target reached.{" "}
              {state.tradedDays < state.minTradingDays ? `The firm needs ${state.minTradingDays - state.tradedDays} more trading day(s): place a very small trade on each. ` : ""}
              {last ? "This was the last phase." : "When the firm confirms, start the next phase."}
            </p>
          )}
          <ChallengeMeters state={state} />
        </div>
      ) : (
        <p className="mt-2 text-[11px] text-zinc-400">Progress appears after the first closed trade.</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {!last && state?.targetReached && (
          <Button size="sm" disabled={busy} onClick={() => onChange({ action: "next_phase" })}>
            Start {setup.ruleset.phases[setup.phaseIndex + 1].name}
          </Button>
        )}
        {confirmOff ? (
          <>
            <Button size="sm" variant="destructive" disabled={busy} onClick={() => onChange({ action: "set_prop_challenge", rulesetId: null })}>Turn off Challenge Guard</Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmOff(false)}>Keep it</Button>
          </>
        ) : (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmOff(true)}>Turn off</Button>
        )}
      </div>
      <p className="mt-2 text-[10px] leading-4 text-zinc-500">
        Counts this strategy&apos;s trades only (result in R × {setup.riskPct}%), not other trades on the account. Losses on open trades are not
        seen until they close. Check the firm&apos;s current rules.
      </p>
    </section>
  );
}
