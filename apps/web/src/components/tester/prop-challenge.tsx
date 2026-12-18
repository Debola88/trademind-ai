"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Lock } from "lucide-react";
import type { ChallengeResult, TradeLog } from "@trademind/shared/prop/simulate";
import { decodeTradeLog, RISK_STEPS, scanRisk, simulateChallenge } from "@trademind/shared/prop/simulate";
import { FREE_PROP_RULESET_ID, normalizeRuleset, PROP_RULESETS, type PropRuleset } from "@trademind/shared/prop/rulesets";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { PanelTitle, cx } from "../pages/shared";

/** Below this many tested trades the odds swing too much to lean on. */
const FEW_TRADES = 30;

type Access = "basic" | "full";

function tone(passPct: number) {
  if (passPct >= 60) return { text: "text-emerald-300", bar: "bg-emerald-400", word: "Good odds" };
  if (passPct >= 30) return { text: "text-amber-300", bar: "bg-amber-400", word: "Coin-flip odds" };
  return { text: "text-rose-300", bar: "bg-rose-400", word: "Poor odds" };
}

const pct = (value: number) => `${value < 1 && value > 0 ? "<1" : Math.round(value)}%`;

function NumberField({ label, value, onChange, min, max, step = 1, suffix }: { label: string; value: number; onChange: (value: number) => void; min: number; max: number; step?: number; suffix?: string }) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      <span className="relative block">
        <input
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          value={Number.isFinite(value) ? value : ""}
          onChange={(event) => onChange(Number(event.target.value))}
          // 16px on phones so iOS does not zoom in on tap.
          className="input-control !text-[16px] sm:!text-[12px]"
        />
        {suffix && <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-zinc-500">{suffix}</span>}
      </span>
    </label>
  );
}

const CUSTOM_START = {
  target1: 10,
  target2: 5,
  twoPhases: true,
  daily: 5,
  maxLoss: 10,
  trailing: false,
  minDays: 4,
};

/**
 * "Would this strategy pass a prop-firm challenge?" estimated from the test's
 * own trades (see packages/shared/src/prop/simulate.mjs). Runs in the browser.
 */
export function PropChallenge({ tradeLog, access, subtitle }: { tradeLog: TradeLog | null | undefined; access: Access; subtitle?: string }) {
  const full = access === "full";
  const [rulesetId, setRulesetId] = useState(FREE_PROP_RULESET_ID);
  const [riskPct, setRiskPct] = useState(1);
  const [accountSize, setAccountSize] = useState(100_000);
  const [fee, setFee] = useState(0);
  const [custom, setCustom] = useState(CUSTOM_START);

  const trades = useMemo(() => decodeTradeLog(tradeLog), [tradeLog]);
  const locked = !full && rulesetId !== FREE_PROP_RULESET_ID;

  const ruleset: PropRuleset | null = useMemo(() => {
    if (rulesetId !== "custom") return PROP_RULESETS.find((item) => item.id === rulesetId) ?? null;
    const phase = (name: string, target: number) => ({
      name,
      profitTargetPct: target,
      maxDailyLossPct: custom.daily,
      maxLossPct: custom.maxLoss,
      maxLossType: custom.trailing ? "trailing" : "static",
      minTradingDays: custom.minDays,
      minProfitableDays: 0,
      maxDays: null,
      bestDayMaxSharePct: null,
    });
    return normalizeRuleset({
      id: "custom",
      firm: "Custom",
      name: "Your rules",
      phases: custom.twoPhases ? [phase("Phase 1", custom.target1), phase("Phase 2", custom.target2)] : [phase("Challenge", custom.target1)],
    });
  }, [rulesetId, custom]);

  // The simulation can take a second on a slow phone, so it runs a moment after
  // the last change (not on every keystroke), outside the render.
  const [result, setResult] = useState<ChallengeResult | null>(null);
  const [scan, setScan] = useState<ReturnType<typeof scanRisk>>(null);
  const [calculating, setCalculating] = useState(false);
  useEffect(() => {
    if (!ruleset || locked || trades.length === 0) {
      setResult(null);
      setScan(null);
      return;
    }
    setCalculating(true);
    const timer = setTimeout(() => {
      setResult(simulateChallenge({ trades, ruleset, riskPct, attempts: 5000 }));
      setCalculating(false);
    }, 250);
    return () => clearTimeout(timer);
  }, [trades, ruleset, riskPct, locked]);
  useEffect(() => {
    if (!full || !ruleset || trades.length === 0) {
      setScan(null);
      return;
    }
    const timer = setTimeout(() => setScan(scanRisk({ trades, ruleset, attempts: 1000 })), 600);
    return () => clearTimeout(timer);
  }, [full, trades, ruleset]);

  if (!tradeLog || trades.length === 0) {
    return (
      <section className="panel">
        <PanelTitle title="Prop challenge" subtitle="Your chance of passing a funded-account challenge with these rules." />
        <p className="micro-disclaimer">
          This test was saved before challenge odds were added, or it had too many trades to keep. Run the test again to see
          your odds of passing FTMO and other prop-firm challenges.
        </p>
      </section>
    );
  }

  const few = trades.length < FEW_TRADES;
  // The box keeps whatever is typed; the sums use a sensible size while it is being edited.
  const size = accountSize >= 1000 && accountSize <= 2_000_000 ? accountSize : 100_000;
  const money = (sharePct: number) => `$${Math.round((size * sharePct) / 100).toLocaleString()}`;
  const look = result ? tone(result.passPct) : null;
  const firstPhase = ruleset?.phases[0];

  return (
    <section className="panel">
      <PanelTitle
        title="Prop challenge"
        subtitle={subtitle ?? "Your chance of passing a funded-account challenge, from this test's own trades."}
      />

      <div className="grid gap-3 sm:grid-cols-4">
        <div className="sm:col-span-2">
          <span className="field-label">CHALLENGE</span>
          <Select value={rulesetId} onValueChange={setRulesetId}>
            <SelectTrigger className="input-control"><SelectValue /></SelectTrigger>
            <SelectContent>
              {PROP_RULESETS.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.name}{!full && item.id !== FREE_PROP_RULESET_ID ? " · Pro" : ""}
                </SelectItem>
              ))}
              <SelectItem value="custom">Your own rules{!full ? " · Pro" : ""}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <span className="field-label">RISK PER TRADE</span>
          <Select value={String(riskPct)} onValueChange={(value) => setRiskPct(Number(value))}>
            <SelectTrigger className="input-control"><SelectValue /></SelectTrigger>
            <SelectContent>
              {RISK_STEPS.map((step) => <SelectItem key={step} value={String(step)}>{step}% of the account</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <NumberField label="ACCOUNT SIZE" value={accountSize} onChange={(value) => setAccountSize(value)} min={1000} max={2000000} step={1000} suffix="$" />
      </div>

      {rulesetId === "custom" && full && (
        <div className="mt-3 grid gap-3 rounded-lg border border-zinc-800 p-3 sm:grid-cols-4">
          <NumberField label={custom.twoPhases ? "PHASE 1 TARGET" : "PROFIT TARGET"} value={custom.target1} onChange={(value) => setCustom({ ...custom, target1: value })} min={0.5} max={50} step={0.5} suffix="%" />
          {custom.twoPhases && <NumberField label="PHASE 2 TARGET" value={custom.target2} onChange={(value) => setCustom({ ...custom, target2: value })} min={0.5} max={50} step={0.5} suffix="%" />}
          <NumberField label="DAILY LOSS LIMIT" value={custom.daily} onChange={(value) => setCustom({ ...custom, daily: value })} min={0.5} max={20} step={0.5} suffix="%" />
          <NumberField label="MAX LOSS" value={custom.maxLoss} onChange={(value) => setCustom({ ...custom, maxLoss: value })} min={1} max={50} step={0.5} suffix="%" />
          <NumberField label="MIN TRADING DAYS" value={custom.minDays} onChange={(value) => setCustom({ ...custom, minDays: Math.round(value) })} min={0} max={60} />
          <label className="flex items-center gap-2 text-[12px] text-zinc-300 sm:col-span-2">
            <input type="checkbox" checked={custom.twoPhases} onChange={(event) => setCustom({ ...custom, twoPhases: event.target.checked })} /> Two phases
          </label>
          <label className="flex items-center gap-2 text-[12px] text-zinc-300 sm:col-span-2">
            <input type="checkbox" checked={custom.trailing} onChange={(event) => setCustom({ ...custom, trailing: event.target.checked })} /> Max loss trails the highest balance
          </label>
        </div>
      )}

      {firstPhase && !locked && rulesetId !== "custom" && (
        <p className="mt-2 text-[11px] leading-5 text-zinc-500">
          {ruleset!.phases.map((phase) => `${phase.name}: +${phase.profitTargetPct}% target`).join(" · ")} ·{" "}
          {firstPhase.maxDailyLossPct >= firstPhase.maxLossPct ? "no daily loss limit" : `daily loss ${firstPhase.maxDailyLossPct}%`} ·
          max loss {firstPhase.maxLossPct}%{firstPhase.maxLossType === "trailing" ? " (trailing)" : ""}
          {firstPhase.minTradingDays ? ` · at least ${firstPhase.minTradingDays} trading days` : ""}
          {firstPhase.minProfitableDays ? ` · ${firstPhase.minProfitableDays} profitable days` : ""}
          {firstPhase.bestDayMaxSharePct ? ` · best day at most ${firstPhase.bestDayMaxSharePct}% of profit` : ""}. Rules checked {ruleset!.checkedOn}; firms change them, so check before you buy.
        </p>
      )}
      {!locked && ruleset?.note && rulesetId !== "custom" && (
        <p className="mt-2 rounded-md border border-amber-400/25 bg-amber-950/15 p-2.5 text-[11px] leading-5 text-amber-100">{ruleset.note}</p>
      )}

      {locked && (
        <div className="mt-4 flex flex-col items-start gap-3 rounded-lg border border-brand-300/30 bg-brand-300/5 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-start gap-2 text-[12px] leading-5 text-zinc-200">
            <Lock className="mt-0.5 size-3.5 shrink-0 text-brand-300" aria-hidden />
            Every firm, your own rules, the best-risk finder and Challenge Guard (which pauses your strategy before it breaks a firm&apos;s limit) come with Pro.
          </p>
          <Link href="/billing" className="shrink-0 rounded-md bg-brand-300 px-3 py-2 text-[12px] font-semibold text-zinc-950 hover:bg-brand-200">Upgrade to Pro</Link>
        </div>
      )}

      {result && look && (
        <>
          <div className={cx("mt-4 grid gap-4 transition-opacity sm:grid-cols-[auto_1fr] sm:items-center", (few || calculating) && "opacity-60")} aria-busy={calculating}>
            <div>
              <div className={cx("text-[44px] font-semibold leading-none tabular-nums", look.text)}>{pct(result.passPct)}</div>
              <div className="mt-1 text-[12px] text-zinc-400">chance of passing · {calculating ? "Updating…" : look.word}</div>
            </div>
            <div className="space-y-2">
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-zinc-800" aria-hidden>
                <div className="bg-emerald-400" style={{ width: `${result.passPct}%` }} />
                <div className="bg-rose-400" style={{ width: `${result.failPct.dailyLoss}%` }} />
                <div className="bg-orange-400" style={{ width: `${result.failPct.maxLoss}%` }} />
                <div className="bg-zinc-500" style={{ width: `${result.failPct.time}%` }} />
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-400">
                <span><i className="mr-1 inline-block size-2 rounded-full bg-emerald-400" />Passed {pct(result.passPct)}</span>
                <span><i className="mr-1 inline-block size-2 rounded-full bg-rose-400" />Broke the daily loss limit {pct(result.failPct.dailyLoss)}</span>
                <span><i className="mr-1 inline-block size-2 rounded-full bg-orange-400" />Broke the max loss {pct(result.failPct.maxLoss)}</span>
                {result.failPct.time > 0 && <span><i className="mr-1 inline-block size-2 rounded-full bg-zinc-500" />Too slow {pct(result.failPct.time)}</span>}
              </div>
            </div>
          </div>

          <div className="signal-card-facts mt-3">
            {result.medianDaysToPass != null && (
              <span>
                Passing attempts took about {result.medianDaysToPass} trading days (1 in 4 took more than {result.slowDaysToPass}).
              </span>
            )}
            {result.expectedAttempts != null ? (
              <span>
                On average that is {result.expectedAttempts < 1.05 ? "1 attempt" : `${result.expectedAttempts.toFixed(1)} attempts`} per pass
                {fee > 0 ? `, about $${Math.round(fee * result.expectedAttempts).toLocaleString()} in fees` : ""}.
              </span>
            ) : (
              <span className="red">No simulated attempt passed. These rules are not ready for this challenge.</span>
            )}
            {firstPhase && (
              <span>
                At {riskPct}% risk on {money(100)}, each losing trade costs about {money(riskPct)}; the daily limit is {money(firstPhase.maxDailyLossPct)}.
              </span>
            )}
          </div>
          <div className="mt-3 max-w-56">
            <NumberField label="CHALLENGE FEE (OPTIONAL)" value={fee} onChange={(value) => setFee(Math.max(0, value || 0))} min={0} max={10000} step={10} suffix="$" />
          </div>
        </>
      )}

      {!full && result && (
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-zinc-300">
          <Lock className="size-3.5 text-brand-300" aria-hidden />
          With Pro: your odds at FundedNext, The5ers and your own rules, the best risk per trade, and Challenge Guard on a running strategy.
          <Link href="/billing" className="font-semibold text-brand-300 hover:underline">Upgrade</Link>
        </p>
      )}

      {scan && !locked && (
        <div className="mt-5">
          <h3 className="text-[12px] font-semibold text-zinc-200">Best risk per trade for this challenge</h3>
          <p className="mt-0.5 text-[11px] text-zinc-500">
            Risking more passes faster but breaks the loss limits more often. Best here: <strong className="text-zinc-200">{scan.best.riskPct}%</strong>{" "}
            ({pct(result && scan.best.riskPct === riskPct ? result.passPct : scan.best.passPct)} pass).
          </p>
          <div className="mt-2 space-y-1.5">
            {scan.rows.map((row) => (
              <button
                type="button"
                key={row.riskPct}
                onClick={() => setRiskPct(row.riskPct)}
                className={cx("grid w-full grid-cols-[3.5rem_1fr_3rem] items-center gap-2 rounded px-1 py-0.5 text-left text-[11px] hover:bg-zinc-800/60", row.riskPct === riskPct && "bg-zinc-800/80")}
              >
                <span className="tabular-nums text-zinc-300">{row.riskPct}%</span>
                <span className="h-2 overflow-hidden rounded-full bg-zinc-800">
                  <span className={cx("block h-full rounded-full", row.riskPct === scan.best.riskPct ? "bg-brand-300" : tone(row.passPct).bar)} style={{ width: `${Math.max(1, row.passPct)}%` }} />
                </span>
                {/* The row for the risk you chose shows the big (5,000-run) figure, so the page never gives two numbers for the same thing. */}
                  <span className="text-right tabular-nums text-zinc-300">{pct(result && row.riskPct === riskPct ? result.passPct : row.passPct)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {few && result && (
        <p className="mt-3 text-[12px] text-amber-300">
          Only {trades.length} tested trades, which is too few to trust these odds. Test more markets or a longer history.
        </p>
      )}
      <p className="micro-disclaimer mt-3">
        An estimate from {trades.length} tested trades, replayed {result?.attempts.toLocaleString() ?? "5,000"} times in week-long blocks so losing
        streaks stay together. It uses closed-trade results, so losses on open trades during the day are not counted: real daily-loss risk is
        a little higher. It assumes future trades look like these. Not a prediction or financial advice.
      </p>
    </section>
  );
}
