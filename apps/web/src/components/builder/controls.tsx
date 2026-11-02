"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { cx } from "../pages/shared";

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cx("flex flex-col gap-1 text-xs text-slate-400", className)}>
      <span>{label}</span>
      {children}
      {hint && <span className="text-[11px] text-slate-500">{hint}</span>}
    </label>
  );
}

const selectClass =
  "h-9 min-w-0 rounded-md border border-slate-700 bg-slate-950/80 px-2 text-xs text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 disabled:opacity-50";

export function Select<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  className,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <select
      aria-label={ariaLabel}
      value={value}
      onChange={(event) => onChange(event.target.value as T)}
      className={cx(selectClass, className)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

/**
 * A number box that lets you type freely. It reports a value only when the
 * text is a valid number in range, and turns red otherwise, so half-typed
 * input never corrupts the strategy.
 */
export function NumberInput({
  value,
  onChange,
  min,
  max,
  integer = false,
  optional = false,
  ariaLabel,
  className,
  placeholder,
}: {
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  min: number;
  max: number;
  integer?: boolean;
  optional?: boolean;
  ariaLabel: string;
  className?: string;
  placeholder?: string;
}) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  useEffect(() => {
    setText((current) => (Number(current) === value && current.trim() !== "" ? current : value === undefined ? "" : String(value)));
  }, [value]);

  const trimmed = text.trim();
  const parsed = trimmed === "" ? undefined : Number(trimmed);
  const valid =
    parsed === undefined
      ? optional
      : Number.isFinite(parsed) && parsed >= min && parsed <= max && (!integer || Number.isInteger(parsed));

  return (
    <Input
      aria-label={ariaLabel}
      aria-invalid={!valid}
      inputMode="decimal"
      value={text}
      placeholder={placeholder}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        const number = next.trim() === "" ? undefined : Number(next);
        const ok =
          number === undefined
            ? optional
            : Number.isFinite(number) && number >= min && number <= max && (!integer || Number.isInteger(number));
        if (ok) onChange(number);
      }}
      className={cx("h-9 w-24 px-2 text-xs", !valid && "border-rose-500", className)}
    />
  );
}

export function SmallButton({
  children,
  onClick,
  disabled,
  danger,
  label,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={cx(
        "rounded-md border px-2 py-1 text-xs transition-colors disabled:opacity-50",
        danger
          ? "border-rose-500/50 text-rose-300 hover:bg-rose-500/10"
          : "border-slate-700 text-slate-200 hover:bg-slate-800",
      )}
    >
      {children}
    </button>
  );
}
