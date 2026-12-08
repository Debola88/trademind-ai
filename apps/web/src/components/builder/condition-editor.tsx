"use client";

import type { Condition, Operand } from "@trademind/shared/strategy-dsl/schema";
import { describeCondition } from "@/lib/builder/definition";
import { NumberInput, Select, SmallButton } from "./controls";

const NUMBER_CHOICE = "__number__";
const MAX_GROUP_DEPTH = 4;

const COMPARE_OPS: Array<{ value: string; label: string }> = [
  { value: "crossesAbove", label: "crosses above" },
  { value: "crossesBelow", label: "crosses below" },
  { value: ">", label: "is above" },
  { value: ">=", label: "is at or above" },
  { value: "<", label: "is below" },
  { value: "<=", label: "is at or below" },
];

type LeafKind = "compare" | "between" | "rising" | "falling";

// A single rule, as opposed to an all/any/not wrapper around other rules.
type Leaf = Extract<Condition, { op: string }>;

const LEAF_KINDS: Array<{ value: LeafKind; label: string }> = [
  { value: "compare", label: "compares two values" },
  { value: "between", label: "is between two values" },
  { value: "rising", label: "has been rising" },
  { value: "falling", label: "has been falling" },
];

export function defaultLeaf(kind: LeafKind, seriesNames: string[]): Condition {
  const first = seriesNames[0] ?? "close";
  const second = seriesNames[1] ?? 0;
  if (kind === "between") return { op: "between", value: first, low: 0, high: 1 };
  if (kind === "rising" || kind === "falling") return { op: kind, series: first, candles: 3 };
  return { op: "crossesAbove", left: first, right: second };
}

function leafKind(condition: Leaf): LeafKind {
  if ("series" in condition) return condition.op;
  return condition.op === "between" ? "between" : "compare";
}

function seriesOf(operand: Operand) {
  return typeof operand === "string" ? operand : typeof operand === "number" ? null : operand.series;
}

function OperandEditor({
  value,
  seriesNames,
  onChange,
  label,
}: {
  value: Operand;
  seriesNames: string[];
  onChange: (next: Operand) => void;
  label: string;
}) {
  const isNumber = typeof value === "number";
  const offset = typeof value === "object" ? (value.offset ?? 0) : 0;
  const chosen = isNumber ? NUMBER_CHOICE : (seriesOf(value) ?? NUMBER_CHOICE);
  // A reference to an indicator that no longer exists stays visible so it can be fixed.
  const options = [
    ...seriesNames.map((name) => ({ value: name, label: name })),
    ...(!isNumber && !seriesNames.includes(chosen) ? [{ value: chosen, label: `${chosen} (missing)` }] : []),
    { value: NUMBER_CHOICE, label: "a number…" },
  ];
  const withOffset = (series: string, ago: number): Operand => (ago === 0 ? series : { series, offset: ago });

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Select
        ariaLabel={label}
        value={chosen}
        options={options}
        onChange={(next) => onChange(next === NUMBER_CHOICE ? 0 : withOffset(next, offset))}
        className="w-36"
      />
      {isNumber ? (
        <NumberInput ariaLabel={`${label} number`} value={value} min={-1_000_000} max={1_000_000} onChange={(n) => onChange(n ?? 0)} />
      ) : (
        <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500">
          <NumberInput
            ariaLabel={`${label}: candles ago`}
            value={offset}
            min={0}
            max={100}
            integer
            className="w-14"
            onChange={(n) => onChange(withOffset(chosen, n ?? 0))}
          />
          candles ago
        </span>
      )}
    </span>
  );
}

function LeafEditor({
  value,
  kind,
  seriesNames,
  onChange,
  onRemove,
}: {
  value: Leaf;
  kind: LeafKind;
  seriesNames: string[];
  onChange: (next: Condition) => void;
  onRemove?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md bg-zinc-900/60 p-2">
      <Select
        ariaLabel="Kind of rule"
        value={kind}
        options={LEAF_KINDS}
        onChange={(next) => onChange(defaultLeaf(next, seriesNames))}
        className="w-44"
      />
      {"series" in value ? (
        <>
          <Select
            ariaLabel="Indicator"
            value={value.series}
            options={[...new Set([...seriesNames, value.series])].map((name) => ({ value: name, label: seriesNames.includes(name) ? name : `${name} (missing)` }))}
            onChange={(series) => onChange({ ...value, series })}
            className="w-36"
          />
          <span className="text-xs text-zinc-400">for</span>
          <NumberInput ariaLabel="Candles in a row" value={value.candles} min={1} max={50} integer onChange={(n) => onChange({ ...value, candles: n ?? 1 })} className="w-16" />
          <span className="text-xs text-zinc-400">candles in a row</span>
        </>
      ) : value.op === "between" ? (
        <>
          <OperandEditor label="Value" value={value.value} seriesNames={seriesNames} onChange={(next) => onChange({ ...value, value: next })} />
          <span className="text-xs text-zinc-400">between</span>
          <OperandEditor label="Low" value={value.low} seriesNames={seriesNames} onChange={(next) => onChange({ ...value, low: next })} />
          <span className="text-xs text-zinc-400">and</span>
          <OperandEditor label="High" value={value.high} seriesNames={seriesNames} onChange={(next) => onChange({ ...value, high: next })} />
        </>
      ) : (
        <>
          <OperandEditor label="Left side" value={value.left} seriesNames={seriesNames} onChange={(next) => onChange({ ...value, left: next })} />
          <Select
            ariaLabel="Comparison"
            value={value.op}
            options={COMPARE_OPS}
            onChange={(op) => onChange({ ...value, op: op as typeof value.op })}
            className="w-36"
          />
          <OperandEditor label="Right side" value={value.right} seriesNames={seriesNames} onChange={(next) => onChange({ ...value, right: next })} />
        </>
      )}
      {onRemove && (
        <SmallButton danger onClick={onRemove} label="Remove rule">
          Remove
        </SmallButton>
      )}
    </div>
  );
}

function GroupEditor({
  value,
  seriesNames,
  onChange,
  onRemove,
  depth,
}: {
  value: { all: Condition[] } | { any: Condition[] };
  seriesNames: string[];
  onChange: (next: Condition) => void;
  onRemove?: () => void;
  depth: number;
}) {
  const mode = "all" in value ? "all" : "any";
  const children = "all" in value ? value.all : value.any;
  const make = (list: Condition[]): Condition => (mode === "all" ? { all: list } : { any: list });
  return (
    <div className="space-y-2 rounded-md border border-zinc-700 p-2">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          ariaLabel="Group type"
          value={mode}
          options={[
            { value: "all", label: "All of these must be true" },
            { value: "any", label: "Any one of these is enough" },
          ]}
          onChange={(next) => onChange(next === "all" ? { all: children } : { any: children })}
          className="w-56"
        />
        <SmallButton onClick={() => onChange(make([...children, defaultLeaf("compare", seriesNames)]))}>Add rule</SmallButton>
        {mode === "all" && depth === 0 && (
          <span className="basis-full text-[10px] leading-4 text-zinc-500">
            Checked together at the close of each candle. A trade enters only when every rule is true on that same candle; a cross counts only on the candle it happens.
          </span>
        )}
        <SmallButton disabled={depth >= MAX_GROUP_DEPTH} onClick={() => onChange(make([...children, { any: [defaultLeaf("compare", seriesNames)] }]))}>
          Add group
        </SmallButton>
        {onRemove && (
          <SmallButton danger onClick={onRemove} label="Remove group">
            Remove group
          </SmallButton>
        )}
      </div>
      <div className="space-y-2 pl-3">
        {children.length === 0 && <p className="text-xs text-zinc-500">Empty. Add a rule.</p>}
        {children.map((child, index) => (
          <ConditionNode
            key={index}
            value={child}
            seriesNames={seriesNames}
            depth={depth + 1}
            onChange={(next) => onChange(make(children.map((item, i) => (i === index ? next : item))))}
            onRemove={() => onChange(make(children.filter((_, i) => i !== index)))}
          />
        ))}
      </div>
    </div>
  );
}

export function ConditionNode({
  value,
  seriesNames,
  onChange,
  onRemove,
  depth = 1,
}: {
  value: Condition;
  seriesNames: string[];
  onChange: (next: Condition) => void;
  onRemove?: () => void;
  depth?: number;
}) {
  if ("all" in value || "any" in value) {
    return <GroupEditor value={value} seriesNames={seriesNames} onChange={onChange} onRemove={onRemove} depth={depth} />;
  }
  if ("not" in value) {
    return (
      <div className="space-y-2 rounded-md border border-zinc-700 p-2">
        <div className="flex items-center gap-2 text-xs text-zinc-300">
          <strong>Not:</strong> the following must be false
          {onRemove && (
            <SmallButton danger onClick={onRemove} label="Remove not">
              Remove
            </SmallButton>
          )}
        </div>
        <div className="pl-3">
          <ConditionNode value={value.not} seriesNames={seriesNames} depth={depth + 1} onChange={(next) => onChange({ not: next })} />
        </div>
      </div>
    );
  }
  return <LeafEditor value={value} kind={leafKind(value)} seriesNames={seriesNames} onChange={onChange} onRemove={onRemove} />;
}

/** The rules for one side (buy or sell) as an editable group, with a sentence under it. */
export function RuleSide({
  label,
  value,
  seriesNames,
  onChange,
}: {
  label: string;
  value: Condition | undefined;
  seriesNames: string[];
  onChange: (next: Condition | undefined) => void;
}) {
  if (!value) {
    return (
      <div className="flex items-center gap-3 text-xs text-zinc-400">
        <span>No {label} rule.</span>
        <SmallButton onClick={() => onChange({ all: [defaultLeaf("compare", seriesNames)] })}>Add {label} rule</SmallButton>
      </div>
    );
  }
  const root: Condition = "all" in value || "any" in value ? value : { all: [value] };
  return (
    <div className="space-y-2">
      <ConditionNode value={root} seriesNames={seriesNames} onChange={onChange} />
      <p className="text-xs text-zinc-500">
        In words: {describeCondition(root)}.{" "}
        <SmallButton danger onClick={() => onChange(undefined)}>
          Remove {label} rule
        </SmallButton>
      </p>
    </div>
  );
}

/** A list of independent exit rules; any one firing closes the trade. */
export function ExitRules({
  label,
  rules,
  seriesNames,
  onChange,
}: {
  label: string;
  rules: Condition[];
  seriesNames: string[];
  onChange: (next: Condition[]) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-xs text-zinc-300">
        <strong>{label}</strong>
        <SmallButton disabled={rules.length >= 5} onClick={() => onChange([...rules, defaultLeaf("compare", seriesNames)])}>
          Add exit rule
        </SmallButton>
        {rules.length === 0 && <span className="text-zinc-500">None. The trade ends at the stop, target or time stop.</span>}
      </div>
      {rules.map((rule, index) => (
        <ConditionNode
          key={index}
          value={rule}
          seriesNames={seriesNames}
          onChange={(next) => onChange(rules.map((item, i) => (i === index ? next : item)))}
          onRemove={() => onChange(rules.filter((_, i) => i !== index))}
        />
      ))}
    </div>
  );
}
