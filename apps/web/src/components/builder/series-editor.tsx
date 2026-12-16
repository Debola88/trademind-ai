"use client";

import { useState } from "react";
import { getInstrument, INSTRUMENT_SYMBOLS } from "@trademind/shared/instruments/registry";
import {
  ENTRY_TIMEFRAMES,
  REFERENCE_MARKETS,
  SERIES_TYPES,
  TIMEFRAMES,
  type SeriesDefinition,
  type StrategyDefinition,
} from "@trademind/shared/strategy-dsl/schema";
import {
  addSeries,
  changeSeriesType,
  removeSeries,
  renameSeries,
  SERIES_TYPE_LABELS,
  TIMEFRAME_LABELS,
  updateSeries,
  validateSeriesName,
  type SeriesType,
} from "@/lib/builder/definition";
import { Input } from "@/components/ui/input";
import { PanelTitle } from "../pages/shared";
import { Field, NumberInput, Select, SmallButton } from "./controls";

type ParamRule = string[] | [number, number];

// Another market a rule may read: tradable markets, and the US and German 10-year bond prices.
const MARKET_OPTIONS = [
  { value: "own", label: "The market being tested" },
  ...REFERENCE_MARKETS.map((symbol) => ({ value: symbol, label: `${getInstrument(symbol)?.name ?? symbol} (price falls when the yield rises)` })),
  ...INSTRUMENT_SYMBOLS.map((symbol) => ({ value: symbol, label: symbol })),
];

const PARAM_LABELS: Record<string, string> = {
  period: "Period",
  source: "Price",
  field: "Price",
  fast: "Fast",
  slow: "Slow",
  signal: "Signal",
  output: "Line",
  kPeriod: "%K period",
  dPeriod: "%D period",
  stdDev: "Deviations",
  kind: "Kind",
  strength: "Candles each side",
  basis: "Measured on",
  pattern: "Pattern",
  direction: "Direction",
};

function RenameInput({
  name,
  definition,
  onRename,
}: {
  name: string;
  definition: StrategyDefinition;
  onRename: (to: string) => void;
}) {
  const [text, setText] = useState(name);
  const problem = validateSeriesName(definition, name, text);
  return (
    <div className="flex flex-col gap-1">
      <Input
        aria-label={`Name of ${name}`}
        aria-invalid={problem !== null}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => {
          if (problem === null) onRename(text);
          else setText(name);
        }}
        className="h-9 w-36 px-2 text-xs"
      />
      {problem && <span className="max-w-48 text-[11px] text-rose-300">{problem}</span>}
    </div>
  );
}

function SeriesRow({
  name,
  series,
  definition,
  onChange,
}: {
  name: string;
  series: SeriesDefinition;
  definition: StrategyDefinition;
  onChange: (next: StrategyDefinition) => void;
}) {
  const [blockedBy, setBlockedBy] = useState<string[]>([]);
  const params = Object.entries(SERIES_TYPES[series.type].params as Record<string, ParamRule>);
  const entryIndex = TIMEFRAMES.indexOf(definition.entryTimeframe);
  const frames = TIMEFRAMES.filter((_, index) => index > entryIndex);
  const values = series as Record<string, string | number | undefined>;

  return (
    <li className="rounded-md border border-zinc-800 p-3">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Name">
          <RenameInput name={name} definition={definition} onRename={(to) => onChange(renameSeries(definition, name, to))} />
        </Field>
        <Field label="Indicator">
          <Select
            ariaLabel={`Type of ${name}`}
            value={series.type as SeriesType}
            options={(Object.keys(SERIES_TYPE_LABELS) as SeriesType[]).map((type) => ({ value: type, label: SERIES_TYPE_LABELS[type] }))}
            onChange={(type) => onChange(changeSeriesType(definition, name, type))}
            className="w-64"
          />
        </Field>
        {params.map(([param, rule]) => (
          <Field key={param} label={PARAM_LABELS[param] ?? param}>
            {typeof rule[0] === "string" ? (
              <Select
                ariaLabel={`${PARAM_LABELS[param] ?? param} of ${name}`}
                value={String(values[param] ?? rule[0])}
                options={(rule as string[]).map((option) => ({ value: option, label: option.replace("_", " ") }))}
                onChange={(value) => onChange(updateSeries(definition, name, { [param]: value }))}
              />
            ) : (
              <NumberInput
                ariaLabel={`${PARAM_LABELS[param] ?? param} of ${name}`}
                value={typeof values[param] === "number" ? (values[param] as number) : undefined}
                min={(rule as [number, number])[0]}
                max={(rule as [number, number])[1]}
                integer={param !== "stdDev"}
                onChange={(value) => onChange(updateSeries(definition, name, { [param]: value }))}
              />
            )}
          </Field>
        ))}
        <Field label="Market" hint={series.market ? "Pro: reads this market's prices" : undefined}>
          <Select
            ariaLabel={`Market of ${name}`}
            value={series.market ?? "own"}
            options={MARKET_OPTIONS}
            onChange={(value) => onChange(updateSeries(definition, name, { market: value === "own" ? undefined : value }))}
            className="w-64"
          />
        </Field>
        <Field label="Chart" hint={frames.length === 0 ? "Entry chart only" : undefined}>
          <Select
            ariaLabel={`Chart of ${name}`}
            value={series.timeframe ?? "entry"}
            options={[
              { value: "entry", label: `Entry chart (${TIMEFRAME_LABELS[definition.entryTimeframe]})` },
              ...frames.map((frame) => ({ value: frame as string, label: `${TIMEFRAME_LABELS[frame]} chart` })),
            ]}
            onChange={(value) => onChange(updateSeries(definition, name, { timeframe: value === "entry" ? undefined : (value as SeriesDefinition["timeframe"]) }))}
          />
        </Field>
        <SmallButton
          danger
          label={`Remove ${name}`}
          onClick={() => {
            const result = removeSeries(definition, name);
            setBlockedBy(result.blockedBy);
            if (result.blockedBy.length === 0) onChange(result.definition);
          }}
        >
          Remove
        </SmallButton>
      </div>
      {blockedBy.length > 0 && (
        <p role="alert" className="mt-2 text-xs text-rose-300">
          {name} is still used by {blockedBy.join(", ")}. Change those rules first.
        </p>
      )}
    </li>
  );
}

export function SeriesEditor({
  definition,
  onChange,
}: {
  definition: StrategyDefinition;
  onChange: (next: StrategyDefinition) => void;
}) {
  const [newType, setNewType] = useState<SeriesType>("ema");
  const names = Object.keys(definition.series);
  return (
    <section className="panel">
      <PanelTitle
        title="Indicators"
        subtitle="Name the building blocks your rules use. Indicators on a higher chart (daily, weekly) only become visible once their candle has closed."
      />
      <ul className="space-y-3">
        {names.map((name) => (
          <SeriesRow key={name} name={name} series={definition.series[name]} definition={definition} onChange={onChange} />
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Select
          ariaLabel="Indicator to add"
          value={newType}
          options={(Object.keys(SERIES_TYPE_LABELS) as SeriesType[]).map((type) => ({ value: type, label: SERIES_TYPE_LABELS[type] }))}
          onChange={setNewType}
          className="w-64"
        />
        <SmallButton onClick={() => onChange(addSeries(definition, newType))} disabled={names.length >= 30}>
          Add indicator
        </SmallButton>
        {names.length >= 30 && <span className="text-xs text-zinc-500">At most 30 indicators.</span>}
      </div>
    </section>
  );
}

export const ENTRY_TIMEFRAME_OPTIONS = ENTRY_TIMEFRAMES.map((frame) => ({
  value: frame as string,
  label: `${TIMEFRAME_LABELS[frame]} chart`,
}));
