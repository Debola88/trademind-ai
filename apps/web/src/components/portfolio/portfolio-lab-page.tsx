"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, Loader2, ShieldCheck } from "lucide-react";
import { replayPortfolio, sizingAdvice, type PortfolioReplay, type SizingRow } from "@trademind/shared/portfolio/lab";
import { decodeTradeLog, encodeTradeLog } from "@trademind/shared/prop/simulate";
import { apiCall, ApiError } from "@/lib/client/http";
import { PanelTitle, cx } from "../pages/shared";
import { PropChallenge } from "../tester/prop-challenge";
import { StackTable } from "../ui/stack-table";
import { StatusPill } from "../ui/status-pill";

type TestedRun = { runId: string; pairs: string[]; testedAt: string; tradeCount: number; gatePassed?: boolean | null; tradeLog: unknown };

export type TestedStrategy = {
  strategyId: string;
  name: string;
  entryTimeframe: string | null;
  testedAt: string;
  gatePassed: boolean | null;
  current: boolean;
  /** The latest test, plus earlier tests of the same rules on other markets (a test covers at most four). */
  runs: TestedRun[];
};

type Load =
  | { name: "loading" }
  | { name: "locked" }
  | { name: "error"; message: string }
  | { name: "ready"; strategies: TestedStrategy[] };

/** Below this many trades in the combined replay the numbers swing too much to lean on. */
const FEW_TRADES = 50;

const pct = (value: number, digits = 1) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(digits)}%`;
const loss = (value: number, digits = 1) => (value === 0 ? "0%" : `−${Math.abs(value).toFixed(digits)}%`);
const money = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 0 });
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function Stat({ label, value, tone, foot }: { label: string; value: string; tone?: "good" | "bad"; foot?: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-zinc-800 bg-zinc-950/40 p-3">
      <p className="text-[10px] tracking-wide text-zinc-500 uppercase">{label}</p>
      <p className={cx("mt-1 font-mono text-[17px] font-medium tabular-nums", tone === "good" ? "text-emerald-300" : tone === "bad" ? "text-rose-300" : "text-zinc-100")}>{value}</p>
      {foot && <p className="mt-0.5 text-[10px] leading-4 text-zinc-500">{foot}</p>}
    </div>
  );
}

function NumberField({ label, value, onChange, min, max, step, suffix, help }: { label: string; value: number; onChange: (value: number) => void; min: number; max: number; step: number; suffix?: string; help?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="flex min-w-0 flex-col justify-between text-[11px] leading-4 text-zinc-400">
      <span>{label}</span>
      <span className="mt-1 flex items-center gap-1.5">
        <input
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          value={draft ?? String(value)}
          onChange={(event) => {
            setDraft(event.target.value);
            const parsed = Number(event.target.value);
            if (event.target.value.trim() !== "" && Number.isFinite(parsed) && parsed >= min && parsed <= max) onChange(parsed);
          }}
          onBlur={() => {
            if (draft === null) return;
            const parsed = Number(draft);
            onChange(Math.min(max, Math.max(min, draft.trim() === "" || !Number.isFinite(parsed) ? value : parsed)));
            setDraft(null);
          }}
          className="h-9 w-full min-w-0 rounded-md border border-zinc-700 bg-zinc-950/80 px-2 text-right font-mono text-xs text-zinc-100 tabular-nums"
        />
        {suffix && <span className="text-zinc-500">{suffix}</span>}
      </span>
      {help && <span className="mt-1 text-[10px] text-zinc-500">{help}</span>}
    </label>
  );
}

/** Colour for a month's result: green for gains, red for losses, stronger with size. */
function monthTone(value: number | undefined) {
  if (value === undefined) return "bg-zinc-900/40 text-zinc-600";
  if (Math.abs(value) < 0.05) return "bg-zinc-800/60 text-zinc-400";
  const strength = Math.min(1, Math.abs(value) / 3);
  if (value > 0) return strength > 0.66 ? "bg-emerald-500/35 text-emerald-100" : strength > 0.33 ? "bg-emerald-500/20 text-emerald-200" : "bg-emerald-500/10 text-emerald-200";
  return strength > 0.66 ? "bg-rose-500/35 text-rose-100" : strength > 0.33 ? "bg-rose-500/20 text-rose-200" : "bg-rose-500/10 text-rose-200";
}

function correlationTone(value: number | null) {
  if (value === null) return "text-zinc-600";
  if (value >= 0.6) return "bg-rose-500/25 text-rose-100";
  if (value >= 0.3) return "bg-amber-500/15 text-amber-100";
  if (value <= -0.3) return "bg-sky-500/15 text-sky-100";
  return "text-zinc-300";
}

/** The tests whose trades can be replayed (older or very large tests kept no trade list). */
const usableRuns = (strategy: TestedStrategy) => strategy.runs.filter((run) => decodeTradeLog(run.tradeLog).length > 0);

/** Why a tested strategy cannot be included, or null when it can. */
function exclusion(strategy: TestedStrategy) {
  return usableRuns(strategy).length === 0 ? "Its tests kept no trade list (they are older or very large). Test it again to include it." : null;
}

/** The strategy's trades on every market it was tested on. */
const strategyTrades = (strategy: TestedStrategy) => usableRuns(strategy).flatMap((run) => decodeTradeLog(run.tradeLog));

/**
 * Portfolio Lab: the user's tested strategies replayed as one account, with
 * the combined drawdown, losses that land together, how the strategies move
 * together, how much to risk, and prop-firm odds for the whole portfolio.
 */
export function PortfolioLabPage() {
  const [load, setLoad] = useState<Load>({ name: "loading" });

  useEffect(() => {
    let live = true;
    apiCall<{ strategies: TestedStrategy[] }>("/api/portfolio/strategies").then(
      (result) => live && setLoad({ name: "ready", strategies: result.strategies }),
      (cause) => {
        if (!live) return;
        if (cause instanceof ApiError && cause.code === "PRO_FEATURE") setLoad({ name: "locked" });
        else setLoad({ name: "error", message: cause instanceof Error ? cause.message : "Your tested strategies could not be loaded." });
      },
    );
    return () => {
      live = false;
    };
  }, []);

  if (load.name === "loading") {
    return <div className="h-64 animate-pulse rounded-xl border border-zinc-800 bg-zinc-900/40" aria-label="Loading Portfolio Lab" />;
  }
  if (load.name === "locked") {
    return (
      <section className="panel">
        <PanelTitle title="Portfolio Lab" subtitle="Your strategies replayed as one account: real drawdowns, losses that come together, and how much to risk." />
        <p className="text-[13px] leading-6 text-zinc-300">
          A single test shows average R per trade. Portfolio Lab shows what your account lives with: the yearly return, the deepest fall, the worst day,
          whether your strategies lose together, and the largest risk per trade that keeps your drawdown inside your limit.
        </p>
        <Link href="/billing" className="mt-4 inline-block rounded-md bg-brand-300 px-4 py-2 text-[13px] font-semibold text-zinc-950 hover:bg-brand-200">
          Upgrade to Pro
        </Link>
      </section>
    );
  }
  if (load.name === "error") {
    return (
      <section className="panel">
        <p className="text-[12px] text-rose-300" role="alert">{load.message}</p>
      </section>
    );
  }
  return <PortfolioLabView strategies={load.strategies} />;
}

/** The lab itself, from the user's tested strategies (rendered directly in tests). */
export function PortfolioLabView({ strategies }: { strategies: TestedStrategy[] }) {
  // Start with every strategy that can be included.
  const [selected, setSelected] = useState<Set<string>>(() => new Set(strategies.filter((strategy) => !exclusion(strategy)).map((strategy) => strategy.strategyId)));
  const [riskPct, setRiskPct] = useState(1);
  const [maxOpenPerStrategy, setMaxOpenPerStrategy] = useState(2);
  const [maxOpenTotal, setMaxOpenTotal] = useState(0);
  const [startingBalance, setStartingBalance] = useState(10_000);
  const [drawdownLimit, setDrawdownLimit] = useState(10);
  const [advice, setAdvice] = useState<ReturnType<typeof sizingAdvice> | "working">("working");

  const included = useMemo(
    () => strategies.filter((strategy) => selected.has(strategy.strategyId) && !exclusion(strategy)),
    [strategies, selected],
  );

  const replay: PortfolioReplay | null = useMemo(() => {
    if (included.length === 0) return null;
    return replayPortfolio({
      strategies: included.map((strategy) => ({ id: strategy.strategyId, name: strategy.name, trades: strategyTrades(strategy) })),
      riskPct,
      maxOpenPerStrategy,
      maxOpenTotal: maxOpenTotal > 0 ? maxOpenTotal : null,
      startingBalance,
    });
  }, [included, riskPct, maxOpenPerStrategy, maxOpenTotal, startingBalance]);

  // The sizing advice resamples thousands of years; it runs after the page has drawn.
  useEffect(() => {
    if (!replay) {
      setAdvice(null);
      return;
    }
    setAdvice("working");
    const timer = setTimeout(() => setAdvice(sizingAdvice({ trades: replay.accepted, maxDrawdownPct: drawdownLimit, paths: 2000 })), 50);
    return () => clearTimeout(timer);
  }, [replay, drawdownLimit]);

  // The combined trades, packed like a test's trade log, for the prop challenge odds.
  const combinedLog = useMemo(
    () =>
      replay
        ? encodeTradeLog(replay.accepted.map((trade) => ({ entryTime: new Date(trade.entryMs).toISOString(), exitTime: new Date(trade.exitMs).toISOString(), netR: trade.r })))
        : null,
    [replay],
  );

  const chart = useMemo(() => {
    if (!replay) return [];
    // At most about 400 points, so long histories stay quick to draw.
    const step = Math.max(1, Math.ceil(replay.curve.length / 400));
    return replay.curve.filter((_, index) => index % step === 0 || index === replay.curve.length - 1).map((point) => ({ time: new Date(point.timeMs).toISOString().slice(0, 10), equity: Math.round(point.equity * 100) / 100 }));
  }, [replay]);

  const monthGrid = useMemo(() => {
    if (!replay) return [];
    const byKey = new Map(replay.monthly.map((month) => [month.key, month.pct]));
    const years = [...new Set(replay.monthly.map((month) => month.key.slice(0, 4)))].sort();
    return years.map((year) => {
      const values = MONTHS.map((_, index) => byKey.get(`${year}-${String(index + 1).padStart(2, "0")}`));
      const growth = values.reduce<number>((product, value) => product * (1 + (value ?? 0) / 100), 1);
      return { year, values, total: (growth - 1) * 100 };
    });
  }, [replay]);

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="dashboard-stack">
      <section className="panel">
        <PanelTitle
          title="Strategies in the portfolio"
          subtitle="Each strategy's latest finished test. Tick the ones to run together on one account."
        />
        {strategies.length === 0 ? (
          <p className="text-[12px] leading-6 text-zinc-400">
            No tested strategies yet. Save a strategy and run it in the <Link href="/tester" className="text-brand-300 hover:underline">Strategy Tester</Link>, then come back.
          </p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {strategies.map((strategy) => {
              const reason = exclusion(strategy);
              const usable = usableRuns(strategy);
              const skippedMarkets = reason ? [] : strategy.runs.filter((run) => !usable.includes(run)).flatMap((run) => run.pairs);
              const checked = selected.has(strategy.strategyId) && !reason;
              return (
                <li key={strategy.strategyId}>
                  <label
                    className={cx(
                      "flex h-full gap-3 rounded-lg border p-3 transition-colors",
                      reason ? "cursor-not-allowed border-zinc-800 opacity-70" : checked ? "cursor-pointer border-brand-300/50 bg-brand-300/[0.04]" : "cursor-pointer border-zinc-800 hover:border-zinc-700",
                    )}
                  >
                    <input type="checkbox" className="mt-1 accent-brand-300" checked={checked} disabled={Boolean(reason)} onChange={() => toggle(strategy.strategyId)} />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[13px] font-medium text-zinc-100">{strategy.name}</span>
                        {strategy.runs.some((run) => run.gatePassed) && (
                          <StatusPill tone="positive">{`Gate passed on ${strategy.runs.filter((run) => run.gatePassed).flatMap((run) => run.pairs).join(", ")}`}</StatusPill>
                        )}
                        {strategy.runs.some((run) => run.gatePassed === false) && (
                          <StatusPill tone="warning">{`Not passed on ${strategy.runs.filter((run) => run.gatePassed === false).flatMap((run) => run.pairs).join(", ")}`}</StatusPill>
                        )}
                        {!strategy.current && <StatusPill tone="warning">Older rules</StatusPill>}
                      </span>
                      <span className="mt-1 block text-[11px] leading-4 text-zinc-500">
                        {(usable.length > 0 ? usable : strategy.runs).flatMap((run) => run.pairs).join(", ")} · {strategy.entryTimeframe ?? "?"} ·{" "}
                        {usable.reduce((sum, run) => sum + run.tradeCount, 0)} trades · tested {strategy.testedAt.slice(0, 10)}
                      </span>
                      {reason ? (
                        <span className="mt-1 block text-[11px] leading-4 text-amber-200">{reason}</span>
                      ) : skippedMarkets.length > 0 ? (
                        <span className="mt-1 block text-[11px] leading-4 text-amber-200">Left out: {skippedMarkets.join(", ")} (those tests kept no trade list).</span>
                      ) : !strategy.current ? (
                        <span className="mt-1 block text-[11px] leading-4 text-zinc-400">The rules changed after this test; the tested version is used.</span>
                      ) : null}
                      {(reason || skippedMarkets.length > 0 || !strategy.current) && (
                        <Link href={`/tester?strategy=${strategy.strategyId}`} className="mt-1 inline-block text-[11px] text-brand-300 hover:underline">
                          Test it now
                        </Link>
                      )}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {strategies.length > 0 && (
        <section className="panel">
          <PanelTitle title="Account settings" subtitle="The same limits your strategies run with: a share of the balance per trade, and caps on open trades." />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <NumberField label="Risk per trade" value={riskPct} onChange={setRiskPct} min={0.1} max={5} step={0.25} suffix="%" />
            <NumberField label="Max open per strategy" value={maxOpenPerStrategy} onChange={(value) => setMaxOpenPerStrategy(Math.round(value))} min={1} max={20} step={1} />
            <NumberField label="Max open in total" value={maxOpenTotal} onChange={(value) => setMaxOpenTotal(Math.round(value))} min={0} max={50} step={1} help="0 = no limit" />
            <NumberField label="Starting balance" value={startingBalance} onChange={setStartingBalance} min={100} max={100_000_000} step={1000} />
            <NumberField label="Your drawdown limit" value={drawdownLimit} onChange={setDrawdownLimit} min={1} max={50} step={1} suffix="%" help="Used by the sizing advice" />
          </div>
        </section>
      )}

      {strategies.length > 0 && !replay && (
        <section className="panel">
          <p className="text-[12px] text-zinc-400">Tick at least one strategy that can be included to see the portfolio.</p>
        </section>
      )}

      {replay && (
        <>
          <section className="panel">
            <PanelTitle
              title="The account"
              subtitle={`${replay.tradesTaken} trades from ${new Date(replay.curve[0].timeMs).toISOString().slice(0, 10)} to ${new Date(replay.curve.at(-1)!.timeMs).toISOString().slice(0, 10)}, replayed on one balance.`}
            />
            {replay.tradesTaken < FEW_TRADES && (
              <p className="mb-3 flex gap-2 rounded-md border border-amber-500/25 bg-amber-950/20 p-2.5 text-[11px] leading-5 text-amber-100">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                Only {replay.tradesTaken} trades: too few for these figures to be reliable. Test more markets or a longer history.
              </p>
            )}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
              <Stat label="Per year" value={pct(replay.perYearPct)} tone={replay.perYearPct >= 0 ? "good" : "bad"} foot={`${pct(replay.totalReturnPct)} in total · fell ${loss(replay.maxDrawdownPct)} at worst, against your ${drawdownLimit}% limit`} />
              <Stat label="Balance" value={money(replay.endingBalance)} foot={`from ${money(replay.startingBalance)}`} />
              <Stat label="Deepest fall" value={loss(replay.maxDrawdownPct)} tone="bad" foot="peak to low, closed trades" />
              <Stat label="Worst day" value={loss(replay.worstDayPct)} tone="bad" />
              <Stat label="Worst week" value={loss(replay.worstWeekPct)} tone="bad" />
              <Stat label="Worst month" value={loss(replay.worstMonthPct)} tone="bad" foot={`best ${pct(replay.bestMonthPct)}`} />
              <Stat label="Losing months" value={`${replay.losingMonths} of ${replay.months}`} />
              <Stat label="Most at risk at once" value={`${replay.peakOpenRiskPct.toFixed(1)}%`} foot="of the balance, open trades" />
            </div>
            {replay.tradesSkipped > 0 && (
              <p className="mt-2 text-[11px] text-zinc-500">
                {replay.tradesSkipped} tested trades were skipped because the open-trade limits were full, as they would be live.
              </p>
            )}
            <div className="mt-4 h-56 w-full sm:h-64" aria-label="Account balance over time" role="img">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chart} margin={{ top: 6, right: 4, bottom: 0, left: 4 }}>
                  <defs>
                    <linearGradient id="labFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#36d6b0" stopOpacity={0.25} />
                      <stop offset="100%" stopColor="#36d6b0" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#233349" strokeDasharray="3 4" vertical={false} />
                  <XAxis dataKey="time" tick={{ fill: "#8292a8", fontSize: 10 }} tickLine={false} axisLine={false} minTickGap={40} tickFormatter={(time: string) => time.slice(0, 7)} />
                  <YAxis domain={["auto", "auto"]} tick={{ fill: "#8292a8", fontSize: 10 }} tickLine={false} axisLine={false} width={56} tickFormatter={(value: number) => money(value)} />
                  <Tooltip
                    contentStyle={{ background: "#101d2c", border: "1px solid #2a3b50", borderRadius: 8, color: "#e7effb", fontSize: 12 }}
                    formatter={(value) => [money(Number(value)), "Balance"]}
                  />
                  <Area type="monotone" dataKey="equity" stroke="#36d6b0" strokeWidth={2} fill="url(#labFill)" isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="panel">
            <PanelTitle title="Month by month" subtitle="Each month's result on the account. A year with many red months is hard to sit through, even when the total is positive." />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-separate border-spacing-1 text-center font-mono text-[11px] tabular-nums">
                <thead>
                  <tr>
                    <th className="px-1 text-left font-sans text-[10px] font-medium text-zinc-500">Year (total)</th>
                    {MONTHS.map((month) => <th key={month} className="px-1 font-sans text-[10px] font-medium text-zinc-500">{month}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {monthGrid.map((row) => (
                    <tr key={row.year}>
                      {/* The year's total sits beside the year, so it is visible without scrolling sideways. */}
                      <td className="px-1 text-left text-zinc-400">
                        {row.year} <span className={cx("font-semibold", row.total >= 0 ? "text-emerald-300" : "text-rose-300")}>{pct(row.total)}</span>
                      </td>
                      {row.values.map((value, index) => (
                        <td key={index} className={cx("rounded px-1 py-1.5", monthTone(value))}>{value === undefined ? "·" : Math.abs(value) < 0.05 ? "0.0" : value.toFixed(1)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid gap-3 xl:grid-cols-2">
            <section className="panel">
              <PanelTitle title="Losses that came together" subtitle="Days when two or more trades closed at a loss. These are what break daily loss limits." />
              {replay.lossClusters.count === 0 ? (
                <p className="text-[12px] text-emerald-200">No day had more than one losing trade.</p>
              ) : (
                <>
                  <p className="mb-2 text-[12px] text-zinc-300">{replay.lossClusters.count} {replay.lossClusters.count === 1 ? "day" : "days"} with several losses. The worst:</p>
                  <ul className="space-y-1.5">
                    {replay.lossClusters.worst.map((cluster) => (
                      <li key={cluster.day} className="flex flex-wrap items-baseline justify-between gap-2 rounded-md border border-zinc-800 px-3 py-2 text-[12px]">
                        <span className="text-zinc-200">
                          {cluster.day} · {cluster.losses} losses
                          <span className="ml-1 text-zinc-500">({cluster.strategyIds.map((id) => included.find((strategy) => strategy.strategyId === id)?.name ?? id).join(", ")})</span>
                        </span>
                        <span className="font-mono text-rose-300 tabular-nums">{loss(cluster.pct, 2)}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>

            <section className="panel">
              <PanelTitle title="Each strategy's part" subtitle="Trades it took on the shared account, and how much of the gain or loss it brought." />
              <StackTable className="w-full text-[12px]">
                <thead>
                  <tr className="text-left text-[10px] text-zinc-500">
                    <th className="py-1.5 pr-2 font-medium">Strategy</th>
                    <th className="py-1.5 pr-2 text-right font-medium">Trades</th>
                    <th className="py-1.5 pr-2 text-right font-medium">Skipped</th>
                    <th className="py-1.5 pr-2 text-right font-medium">Win rate</th>
                    <th className="py-1.5 text-right font-medium">Brought</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-900">
                  {replay.strategies.map((row) => (
                    <tr key={row.id}>
                      <td className="py-1.5 pr-2 text-zinc-200">{row.name}</td>
                      <td className="py-1.5 pr-2 text-right font-mono tabular-nums">{row.taken}</td>
                      <td className="py-1.5 pr-2 text-right font-mono tabular-nums text-zinc-400">{row.skipped}</td>
                      <td className="py-1.5 pr-2 text-right font-mono tabular-nums">{row.winRatePct === null ? "–" : `${row.winRatePct.toFixed(0)}%`}</td>
                      <td className={cx("py-1.5 text-right font-mono tabular-nums", row.contributionPct >= 0 ? "text-emerald-300" : "text-rose-300")}>{pct(row.contributionPct)}</td>
                    </tr>
                  ))}
                </tbody>
              </StackTable>
            </section>
          </div>

          {included.length > 1 && (
            <section className="panel">
              <PanelTitle
                title="Do they move together?"
                subtitle="How closely each pair of strategies' daily results rise and fall together, from −1 (opposite) to +1 (the same). Above 0.6 they add risk more than they spread it."
              />
              <div className="overflow-x-auto">
                <table className="border-separate border-spacing-1 text-center font-mono text-[11px] tabular-nums">
                  <thead>
                    <tr>
                      <th />
                      {replay.strategies.map((row) => (
                        <th key={row.id} className="px-2 text-left font-sans text-[10px] font-medium text-zinc-500" title={row.name}>
                          <span className="block max-w-[9rem] truncate">{row.name}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {replay.strategies.map((row, i) => (
                      <tr key={row.id}>
                        <th className="pr-2 text-left font-sans text-[11px] font-normal text-zinc-300" title={row.name}>
                          <span className="block max-w-[9rem] truncate">{row.name}</span>
                        </th>
                        {replay.correlation[i].map((value, j) => (
                          <td key={j} className={cx("rounded px-2 py-1.5", i === j ? "text-zinc-600" : correlationTone(value))}>{i === j ? "—" : value === null ? "n/a" : value.toFixed(2)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <SizingPanel advice={advice} drawdownLimit={drawdownLimit} riskPct={riskPct} onUse={setRiskPct} />

          <PropChallenge tradeLog={combinedLog} access="full" subtitle="Your chance of passing a funded-account challenge with this whole portfolio, from its combined trades." />

          <p className="micro-disclaimer">
            Built from each strategy&apos;s own tested trades, replayed in time order on one balance. Results use closed trades, so a real drawdown can be deeper by
            up to the risk of the trades open at that moment ({replay.peakOpenRiskPct.toFixed(1)}% at most here). Past results, not a prediction.
          </p>
        </>
      )}
    </div>
  );
}

function SizingPanel({ advice, drawdownLimit, riskPct, onUse }: { advice: ReturnType<typeof sizingAdvice> | "working"; drawdownLimit: number; riskPct: number; onUse: (riskPct: number) => void }) {
  const recommended = advice && advice !== "working" ? advice.recommended : null;
  // A portfolio that loses in a typical year: a smaller risk only loses more slowly, so no size is recommended.
  const losing = advice && advice !== "working" ? advice.rows[0]?.medianYearPct !== undefined && advice.rows[0].medianYearPct <= 0 : false;
  return (
    <section className="panel">
      <PanelTitle
        title="How much to risk per trade"
        subtitle={`Your trades reshuffled into 2,000 possible years (in week-long blocks, so losing streaks stay together). The chance the account's fall stays within your ${drawdownLimit}% limit, at each risk.`}
      />
      {advice === "working" ? (
        <p className="flex items-center gap-2 text-[12px] text-zinc-400" role="status">
          <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Working out the odds…
        </p>
      ) : advice === null ? (
        <p className="text-[12px] text-zinc-400">Not enough trading days in these tests to give sizing advice. Test more markets or a longer history.</p>
      ) : (
        <>
          <div className={cx("mb-3 flex flex-wrap items-center gap-3 rounded-lg border p-3", recommended && !losing ? "border-emerald-400/30 bg-emerald-950/15" : "border-rose-400/30 bg-rose-950/15")}>
            <ShieldCheck size={18} className={recommended && !losing ? "text-emerald-300" : "text-rose-300"} aria-hidden="true" />
            <p className="min-w-0 flex-1 text-[13px] leading-5 text-zinc-100">
              {losing ? (
                <>
                  This portfolio <strong>loses money in a typical year</strong> at every risk tested. A smaller risk only loses more slowly, so no size is
                  recommended. Improve or replace the strategies first.
                </>
              ) : recommended ? (
                <>
                  Risk up to <strong>{recommended.riskPct}% per trade</strong>: {recommended.chanceWithinLimitPct.toFixed(0)}% of simulated years stayed within your {drawdownLimit}% limit.
                  A typical year {pct(recommended.medianYearPct)}; a bad one (1 in 20) {pct(recommended.badYearPct)}.
                </>
              ) : (
                <>Even the lowest risk tested does not keep a 95% chance of staying within {drawdownLimit}%. Allow a larger drawdown, or improve the strategies.</>
              )}
            </p>
            {recommended && !losing && recommended.riskPct !== riskPct && (
              <button type="button" onClick={() => onUse(recommended.riskPct)} className="rounded-md border border-emerald-400/40 px-3 py-1.5 text-[12px] text-emerald-100 hover:bg-emerald-400/10">
                Use {recommended.riskPct}%
              </button>
            )}
          </div>
          <StackTable className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[10px] text-zinc-500">
                <th className="py-1.5 pr-2 font-medium">Risk per trade</th>
                <th className="py-1.5 pr-2 text-right font-medium">Within {drawdownLimit}% limit</th>
                <th className="py-1.5 pr-2 text-right font-medium">Typical year</th>
                <th className="py-1.5 pr-2 text-right font-medium">Bad year (1 in 20)</th>
                <th className="py-1.5 pr-2 text-right font-medium">Bad fall (1 in 20)</th>
                <th className="py-1.5 text-right font-medium">Losing years</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-900">
              {advice.rows.map((row: SizingRow) => (
                <tr key={row.riskPct} className={cx(recommended?.riskPct === row.riskPct && "bg-emerald-400/[0.06]")}>
                  <td className="py-1.5 pr-2 font-mono tabular-nums text-zinc-200">{row.riskPct}%{recommended?.riskPct === row.riskPct ? " ✓" : ""}</td>
                  <td className={cx("py-1.5 pr-2 text-right font-mono tabular-nums", row.chanceWithinLimitPct >= 95 ? "text-emerald-300" : row.chanceWithinLimitPct >= 80 ? "text-amber-200" : "text-rose-300")}>{row.chanceWithinLimitPct.toFixed(0)}%</td>
                  <td className="py-1.5 pr-2 text-right font-mono tabular-nums">{pct(row.medianYearPct)}</td>
                  <td className="py-1.5 pr-2 text-right font-mono tabular-nums text-zinc-400">{pct(row.badYearPct)}</td>
                  <td className="py-1.5 pr-2 text-right font-mono tabular-nums text-rose-300">{loss(row.badDrawdownPct)}</td>
                  <td className="py-1.5 text-right font-mono tabular-nums text-zinc-400">{row.lossYearChancePct.toFixed(0)}%</td>
                </tr>
              ))}
            </tbody>
          </StackTable>
          <p className="mt-2 text-[10px] leading-4 text-zinc-500">
            From {advice.tradingDays} tested trading days. It assumes the future looks like these tests; it cannot know about a crisis the tests never saw.
          </p>
        </>
      )}
    </section>
  );
}

