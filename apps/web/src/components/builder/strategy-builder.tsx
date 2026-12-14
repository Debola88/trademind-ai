"use client";

import { NEWS_EVENTS, NEWS_MAX_MINUTES, type NewsEventId } from "@trademind/shared/strategy-dsl/news-windows";
import { useMemo } from "react";
import type { StrategyDefinition } from "@trademind/shared/strategy-dsl/schema";
import { describeStrategy, TIMEFRAME_LABELS } from "@/lib/builder/definition";
import { Input } from "@/components/ui/input";
import { PanelTitle } from "../pages/shared";
import { ExitRules, RuleSide } from "./condition-editor";
import { Field, NumberInput, Select, SmallButton } from "./controls";
import { ENTRY_TIMEFRAME_OPTIONS, SeriesEditor } from "./series-editor";

type Stop = StrategyDefinition["stop"];
type Target = StrategyDefinition["target"];
type Filters = NonNullable<StrategyDefinition["filters"]>;

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** True when a definition has the parts the builder needs to show it. */
export function isBuildable(value: unknown): value is StrategyDefinition {
  if (value === null || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  const isObject = (candidate: unknown) => candidate !== null && typeof candidate === "object" && !Array.isArray(candidate);
  return (
    isObject(item.meta) &&
    typeof item.entryTimeframe === "string" &&
    isObject(item.series) &&
    isObject(item.entry) &&
    isObject(item.stop) &&
    isObject(item.target)
  );
}

function StopEditor({ definition, onChange }: { definition: StrategyDefinition; onChange: (next: StrategyDefinition) => void }) {
  const stop = definition.stop as Stop & Record<string, number | string | undefined>;
  const set = (next: Stop) => onChange({ ...definition, stop: next });
  const swingSeries = (kind: string) =>
    Object.entries(definition.series)
      .filter(([, item]) =>
        item.type === "swing"
          ? item.kind === kind
          : kind === "low"
            ? item.type === "lowest" && (item.source ?? "low") === "low"
            : item.type === "highest" && (item.source ?? "high") === "high",
      )
      .map(([name]) => ({ value: name, label: name }));
  const lows = swingSeries("low");
  const highs = swingSeries("high");
  const maxStop = stop.maxStopAtr;
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Stop loss">
        <Select
          ariaLabel="Stop type"
          value={stop.type}
          options={[
            { value: "signalCandle", label: "Beyond the entry candle" },
            { value: "atr", label: "A multiple of ATR" },
            { value: "swing", label: "Beyond a swing or recent high/low" },
            { value: "pips", label: "A fixed number of pips (FX)" },
            { value: "points", label: "A fixed number of points (CFDs)" },
          ]}
          onChange={(type) => {
            const keep = maxStop === undefined ? {} : { maxStopAtr: maxStop };
            if (type === "atr") set({ type, multiple: 1.5, ...keep });
            else if (type === "swing") set({ type, longSeries: lows[0]?.value, shortSeries: highs[0]?.value, bufferAtr: 0.25, ...keep });
            else if (type === "pips") set({ type, pips: 20, ...keep });
            else if (type === "points") set({ type, points: 50, ...keep });
            else set({ type: "signalCandle", bufferAtr: 0.1, ...keep });
          }}
          className="w-52"
        />
      </Field>
      {stop.type === "atr" && (
        <>
          <Field label="ATR multiple">
            <NumberInput ariaLabel="ATR multiple" value={stop.multiple as number} min={0.1} max={20} onChange={(n) => set({ ...stop, multiple: n ?? 1.5 } as Stop)} />
          </Field>
          <Field label="ATR period">
            <NumberInput ariaLabel="ATR period" value={stop.period as number | undefined} min={2} max={100} integer optional placeholder="14" onChange={(n) => set({ ...stop, period: n } as Stop)} />
          </Field>
        </>
      )}
      {stop.type === "signalCandle" && (
        <Field label="Extra room (ATR)" hint="Added beyond the candle's low or high">
          <NumberInput ariaLabel="Buffer in ATR" value={stop.bufferAtr as number | undefined} min={0} max={5} optional placeholder="0" onChange={(n) => set({ ...stop, bufferAtr: n } as Stop)} />
        </Field>
      )}
      {stop.type === "swing" && (
        <>
          <Field label="Buy stop uses" hint={lows.length === 0 ? "Add a swing low indicator" : undefined}>
            <Select ariaLabel="Swing low for buys" value={stop.longSeries ?? ""} options={[{ value: "", label: "(none)" }, ...lows]} onChange={(value) => set({ ...stop, longSeries: value || undefined } as Stop)} />
          </Field>
          <Field label="Sell stop uses" hint={highs.length === 0 ? "Add a swing high indicator" : undefined}>
            <Select ariaLabel="Swing high for sells" value={stop.shortSeries ?? ""} options={[{ value: "", label: "(none)" }, ...highs]} onChange={(value) => set({ ...stop, shortSeries: value || undefined } as Stop)} />
          </Field>
          <Field label="Extra room (ATR)">
            <NumberInput ariaLabel="Buffer in ATR" value={stop.bufferAtr as number | undefined} min={0} max={5} optional placeholder="0" onChange={(n) => set({ ...stop, bufferAtr: n } as Stop)} />
          </Field>
        </>
      )}
      {stop.type === "pips" && (
        <Field label="Pips">
          <NumberInput ariaLabel="Stop in pips" value={stop.pips as number} min={1} max={1000} onChange={(n) => set({ ...stop, pips: n ?? 20 } as Stop)} />
        </Field>
      )}
      {stop.type === "points" && (
        <Field label="Points" hint="One point is the market's price step, e.g. 1.0 on US500">
          <NumberInput ariaLabel="Stop in points" value={stop.points as number} min={0.1} max={100000} onChange={(n) => set({ ...stop, points: n ?? 50 } as Stop)} />
        </Field>
      )}
      <Field label="Skip if wider than (ATR)" hint="Optional safety limit">
        <NumberInput ariaLabel="Maximum stop in ATR" value={maxStop as number | undefined} min={0.1} max={20} optional placeholder="no limit" onChange={(n) => set({ ...stop, maxStopAtr: n } as Stop)} />
      </Field>
    </div>
  );
}

function TargetEditor({ definition, onChange }: { definition: StrategyDefinition; onChange: (next: StrategyDefinition) => void }) {
  const target = definition.target as Target & Record<string, number | string | undefined>;
  const set = (next: Target) => onChange({ ...definition, target: next });
  const seriesOptions = Object.keys(definition.series).map((name) => ({ value: name, label: name }));
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Take profit">
        <Select
          ariaLabel="Target type"
          value={target.type}
          options={[
            { value: "rr", label: "A multiple of the risk (R)" },
            { value: "atr", label: "A multiple of ATR" },
            { value: "level", label: "A level from an indicator" },
            { value: "none", label: "No target (use exit rules)" },
          ]}
          onChange={(type) => {
            if (type === "rr") set({ type, r: 2 });
            else if (type === "atr") set({ type, multiple: 3 });
            else if (type === "level") set({ type, longSeries: seriesOptions[0]?.value, shortSeries: seriesOptions[0]?.value });
            else set({ type: "none" });
          }}
          className="w-52"
        />
      </Field>
      {target.type === "rr" && (
        <Field label="R multiple" hint="2 means twice the amount risked">
          <NumberInput ariaLabel="R multiple" value={target.r as number} min={0.2} max={20} onChange={(n) => set({ type: "rr", r: n ?? 2 })} />
        </Field>
      )}
      {target.type === "atr" && (
        <Field label="ATR multiple">
          <NumberInput ariaLabel="Target ATR multiple" value={target.multiple as number} min={0.1} max={50} onChange={(n) => set({ type: "atr", multiple: n ?? 3 })} />
        </Field>
      )}
      {target.type === "level" && (
        <>
          <Field label="Buys aim for">
            <Select ariaLabel="Level for buys" value={target.longSeries ?? ""} options={[{ value: "", label: "(none)" }, ...seriesOptions]} onChange={(value) => set({ ...target, longSeries: value || undefined } as Target)} />
          </Field>
          <Field label="Sells aim for">
            <Select ariaLabel="Level for sells" value={target.shortSeries ?? ""} options={[{ value: "", label: "(none)" }, ...seriesOptions]} onChange={(value) => set({ ...target, shortSeries: value || undefined } as Target)} />
          </Field>
        </>
      )}
    </div>
  );
}

function FiltersEditor({ definition, onChange }: { definition: StrategyDefinition; onChange: (next: StrategyDefinition) => void }) {
  const filters: Filters = definition.filters ?? {};
  const set = (next: Filters) => {
    const cleaned: Filters = { ...next };
    if (!cleaned.sessions?.length) delete cleaned.sessions;
    if (!cleaned.days?.length) delete cleaned.days;
    if (cleaned.minRewardRisk === undefined) delete cleaned.minRewardRisk;
    if (!cleaned.avoidWeekendHold) delete cleaned.avoidWeekendHold;
    if (cleaned.avoidOpenGapMinutes === undefined) delete cleaned.avoidOpenGapMinutes;
    if (!cleaned.confirmCandles) delete cleaned.confirmCandles;
    if (!cleaned.avoidNews?.events.length) delete cleaned.avoidNews;
    onChange({ ...definition, filters: cleaned });
  };
  const sessions = filters.sessions ?? [];
  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <div className="flex items-center gap-2 text-xs text-zinc-300">
          <strong>Trading hours (UTC)</strong>
          <SmallButton disabled={sessions.length >= 4} onClick={() => set({ ...filters, sessions: [...sessions, { startHour: 7, endHour: 12 }] })}>
            Add window
          </SmallButton>
          {sessions.length === 0 && <span className="text-zinc-500">Any hour.</span>}
        </div>
        {sessions.map((session, index) => (
          <div key={index} className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            from
            <NumberInput ariaLabel="Start hour" value={session.startHour} min={0} max={23} integer className="w-16" onChange={(n) => set({ ...filters, sessions: sessions.map((item, i) => (i === index ? { ...item, startHour: n ?? 0 } : item)) })} />
            to
            <NumberInput ariaLabel="End hour" value={session.endHour} min={1} max={24} integer className="w-16" onChange={(n) => set({ ...filters, sessions: sessions.map((item, i) => (i === index ? { ...item, endHour: n ?? 24 } : item)) })} />
            <SmallButton danger label="Remove window" onClick={() => set({ ...filters, sessions: sessions.filter((_, i) => i !== index) })}>
              Remove
            </SmallButton>
          </div>
        ))}
      </div>
      <fieldset className="flex flex-wrap items-center gap-3 text-xs text-zinc-300">
        <legend className="mb-1 text-zinc-400">Days (none ticked means every day)</legend>
        {DAYS.map((day, index) => (
          <label key={day} className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={filters.days?.includes(index) ?? false}
              onChange={(event) => {
                const current = filters.days ?? [];
                set({ ...filters, days: event.target.checked ? [...current, index].sort() : current.filter((item) => item !== index) });
              }}
            />
            {day}
          </label>
        ))}
      </fieldset>
      <Field label="Skip trades offering less than (R)" hint="Checked at the real entry price">
        <NumberInput ariaLabel="Minimum reward to risk" value={filters.minRewardRisk} min={0.1} max={20} optional placeholder="no minimum" onChange={(n) => set({ ...filters, minRewardRisk: n })} />
      </Field>
      <label className="flex items-start gap-2 text-xs text-zinc-300">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={filters.avoidWeekendHold === true}
          onChange={(event) => set({ ...filters, avoidWeekendHold: event.target.checked })}
        />
        <span>
          Flat for the weekend
          <span className="block text-zinc-500">Close trades on the last candle before the market&apos;s weekend close, and open none into it.</span>
        </span>
      </label>
      <label className="flex items-start gap-2 text-xs text-zinc-300">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={Boolean(filters.confirmCandles)}
          onChange={(event) => set({ ...filters, confirmCandles: event.target.checked ? 1 : undefined })}
        />
        <span>
          Wait for confirmation
          <span className="block text-zinc-500">
            Enter only if the entry rules still hold after the setup appears, checked on every candle in between. Fewer, later entries; test it with and without.
          </span>
        </span>
      </label>
      {Boolean(filters.confirmCandles) && (
        <Field label="Candles to confirm for" hint="1 means the rules must still hold on the next candle">
          <NumberInput ariaLabel="Candles to confirm for" value={filters.confirmCandles} min={1} max={10} integer onChange={(n) => set({ ...filters, confirmCandles: n ?? 1 })} />
        </Field>
      )}
      <fieldset className="space-y-2">
        <legend className="text-xs font-medium text-zinc-300">Stay out around data releases</legend>
        <p className="text-[11px] leading-4 text-zinc-500">
          Uses the usual release times on every weekday, not a calendar of real events (none is connected), so it also skips days with no release and cannot see surprise news.
        </p>
        {(Object.keys(NEWS_EVENTS) as NewsEventId[]).map((id) => {
          const news = filters.avoidNews;
          const on = news?.events.includes(id) ?? false;
          return (
            <label key={id} className="flex items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={on}
                onChange={(event) => {
                  const events = event.target.checked ? [...(news?.events ?? []), id] : (news?.events ?? []).filter((item) => item !== id);
                  set({ ...filters, avoidNews: { events, minutesBefore: news?.minutesBefore ?? 30, minutesAfter: news?.minutesAfter ?? 30 } });
                }}
              />
              {NEWS_EVENTS[id].label}
            </label>
          );
        })}
        {filters.avoidNews && filters.avoidNews.events.length > 0 && (
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Minutes before">
              <NumberInput ariaLabel="Minutes to stay out before a release" value={filters.avoidNews.minutesBefore} min={0} max={NEWS_MAX_MINUTES} integer onChange={(n) => set({ ...filters, avoidNews: { ...filters.avoidNews!, minutesBefore: n ?? 0 } })} />
            </Field>
            <Field label="Minutes after">
              <NumberInput ariaLabel="Minutes to stay out after a release" value={filters.avoidNews.minutesAfter} min={0} max={NEWS_MAX_MINUTES} integer onChange={(n) => set({ ...filters, avoidNews: { ...filters.avoidNews!, minutesAfter: n ?? 0 } })} />
            </Field>
          </div>
        )}
      </fieldset>
      <Field label="Wait after the market opens (minutes)" hint="Skips the often gappy first candles of a session">
        <NumberInput ariaLabel="Minutes to wait after the open" value={filters.avoidOpenGapMinutes} min={15} max={240} integer optional placeholder="no wait" onChange={(n) => set({ ...filters, avoidOpenGapMinutes: n })} />
      </Field>
    </div>
  );
}

export function StrategyBuilder({
  definition,
  onChange,
}: {
  definition: StrategyDefinition;
  onChange: (next: StrategyDefinition) => void;
}) {
  const seriesNames = Object.keys(definition.series);
  const summary = useMemo(() => {
    try {
      return describeStrategy(definition);
    } catch {
      return ["This definition cannot be summarised yet."];
    }
  }, [definition]);
  const exits = definition.exits ?? {};

  return (
    <div className="dashboard-stack">
      <section className="panel">
        <PanelTitle title="Basics" />
        <div className="flex flex-wrap items-end gap-4">
          <Field label="Name">
            <Input
              aria-label="Strategy name"
              value={definition.meta.name}
              onChange={(event) => onChange({ ...definition, meta: { ...definition.meta, name: event.target.value } })}
              className="h-9 w-64 px-2 text-xs"
            />
          </Field>
          <Field label="Entry chart" hint="Trades are entered on candles of this size">
            <Select
              ariaLabel="Entry chart"
              value={definition.entryTimeframe}
              options={ENTRY_TIMEFRAME_OPTIONS}
              onChange={(value) => onChange({ ...definition, entryTimeframe: value as StrategyDefinition["entryTimeframe"] })}
              className="w-40"
            />
          </Field>
        </div>
      </section>

      <SeriesEditor definition={definition} onChange={onChange} />

      <section className="panel">
        <PanelTitle title="Entry rules" subtitle={`Checked each time a ${TIMEFRAME_LABELS[definition.entryTimeframe]} candle closes. The trade starts at the next candle's open.`} />
        <div className="space-y-4">
          <div>
            <h3 className="mb-2 text-xs font-semibold text-zinc-200">Buy when</h3>
            <RuleSide
              label="buy"
              value={definition.entry.long}
              seriesNames={seriesNames}
              onChange={(next) => onChange({ ...definition, entry: { ...definition.entry, long: next } })}
            />
          </div>
          <div>
            <h3 className="mb-2 text-xs font-semibold text-zinc-200">Sell when</h3>
            <RuleSide
              label="sell"
              value={definition.entry.short}
              seriesNames={seriesNames}
              onChange={(next) => onChange({ ...definition, entry: { ...definition.entry, short: next } })}
            />
          </div>
        </div>
      </section>

      <section className="panel">
        <PanelTitle title="Stop and target" subtitle="Both are measured from the entry candle's close." />
        <div className="space-y-4">
          <StopEditor definition={definition} onChange={onChange} />
          <TargetEditor definition={definition} onChange={onChange} />
        </div>
      </section>

      <section className="panel">
        <PanelTitle title="Exits" subtitle="Optional ways to close a trade early. A trade also ends at its stop or target." />
        <div className="space-y-4">
          <ExitRules
            label="Close a buy when"
            rules={exits.long ?? []}
            seriesNames={seriesNames}
            onChange={(rules) => onChange({ ...definition, exits: { ...exits, long: rules } })}
          />
          <ExitRules
            label="Close a sell when"
            rules={exits.short ?? []}
            seriesNames={seriesNames}
            onChange={(rules) => onChange({ ...definition, exits: { ...exits, short: rules } })}
          />
          <Field label="Close any trade after this many candles" hint="Leave empty for no time limit">
            <NumberInput
              ariaLabel="Time stop in candles"
              value={definition.timeStopCandles}
              min={1}
              max={2000}
              integer
              optional
              placeholder="no limit"
              onChange={(n) => {
                const next = { ...definition };
                if (n === undefined) delete next.timeStopCandles;
                else next.timeStopCandles = n;
                onChange(next);
              }}
            />
          </Field>
        </div>
      </section>

      <section className="panel">
        <PanelTitle title="Filters" />
        <FiltersEditor definition={definition} onChange={onChange} />
      </section>

      <section className="panel">
        <PanelTitle title="Risk" subtitle="Position size is set so a stop-out loses this share of the account." />
        <div className="flex flex-wrap items-end gap-4">
          <Field label="Risk per trade (%)">
            <NumberInput
              ariaLabel="Risk percent"
              value={definition.risk?.riskPercent ?? 1}
              min={0.1}
              max={5}
              onChange={(n) => onChange({ ...definition, risk: { ...definition.risk, riskPercent: n ?? 1 } })}
            />
          </Field>
          <Field label="Stop for the day after this many losses" hint="Leave empty for no limit">
            <NumberInput
              ariaLabel="Maximum daily losses"
              value={definition.risk?.maxDailyLosses}
              min={1}
              max={20}
              integer
              optional
              placeholder="no limit"
              onChange={(n) => {
                const risk = { ...definition.risk };
                if (n === undefined) delete risk.maxDailyLosses;
                else risk.maxDailyLosses = n;
                onChange({ ...definition, risk });
              }}
            />
          </Field>
        </div>
      </section>

      <section className="panel">
        <PanelTitle title="In plain English" subtitle="What this strategy will do. Check it matches what you meant." />
        <ul className="list-disc space-y-1 pl-5 text-xs text-zinc-300">
          {summary.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}
