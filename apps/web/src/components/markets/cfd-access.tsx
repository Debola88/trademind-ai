"use client";

import { useState } from "react";
import { AlertTriangle, Check } from "lucide-react";
import type { MarketsState } from "@/lib/client/use-markets";
import { Button } from "../ui/button";
import { countries, countryName } from "./countries";
import { useErrorToast } from "@/lib/client/use-error-toast";

type Props = {
  state: MarketsState;
  update: (body: { country?: string; acceptCfdRisk?: true; version?: number }) => Promise<MarketsState>;
  /** "inline" sits under a market picker; "settings" is the full panel body. */
  variant?: "inline" | "settings";
};

const selectClass =
  "h-8 w-full max-w-64 rounded-md border border-zinc-700 bg-zinc-950/80 px-2 text-xs text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400";

/**
 * The steps before CFDs can be used: country of residence (some countries do
 * not allow retail CFDs), then reading and accepting the risk warning.
 */
export function CfdAccess({ state, update, variant = "inline" }: Props) {
  const { cfd } = state;
  const [country, setCountry] = useState(cfd.country ?? "");
  const [read, setRead] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useErrorToast(error);

  async function save(body: Parameters<Props["update"]>[0]) {
    setBusy(true);
    setError("");
    try {
      await update(body);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!cfd.enabled) return null;

  const needsCountry = !cfd.country;
  const restricted = Boolean(cfd.country) && !cfd.allowedInCountry;
  const ready = cfd.allowedInCountry && cfd.riskAccepted;

  return (
    <div className={variant === "inline" ? "rounded-lg border border-amber-500/25 bg-amber-950/20 p-3" : ""}>
      {ready ? (
        <p className="flex items-center gap-2 text-[11px] text-zinc-300">
          <Check size={14} className="text-emerald-400" aria-hidden="true" />
          CFD markets are available. Resident in {countryName(cfd.country)}; risk warning accepted.
        </p>
      ) : (
        <div className="space-y-3 text-[11px] leading-5 text-zinc-300">
          {variant === "inline" && (
            <p className="flex items-center gap-2 font-medium text-amber-100">
              <AlertTriangle size={14} className="text-amber-300" aria-hidden="true" />
              Two steps before you can use CFD markets
            </p>
          )}

          <div>
            <label htmlFor={`cfd-country-${variant}`} className="mb-1 block text-zinc-400">
              1. Country of residence
            </label>
            <div className="flex flex-wrap gap-2">
              <select
                id={`cfd-country-${variant}`}
                className={selectClass}
                value={country}
                onChange={(event) => setCountry(event.target.value)}
                disabled={busy}
              >
                <option value="">Choose…</option>
                {countries().map((item) => (
                  <option key={item.code} value={item.code}>{item.name}</option>
                ))}
              </select>
              <Button size="sm" variant="secondary" disabled={busy || !country || country === cfd.country} onClick={() => void save({ country })}>
                Save
              </Button>
            </div>
            {restricted && (
              <p className="mt-1.5 text-rose-200">CFD markets are not offered to residents of {countryName(cfd.country)}. Forex pairs remain available.</p>
            )}
          </div>

          {!needsCountry && !restricted && (
            <div>
              <p className="mb-1 text-zinc-400">2. Risk warning</p>
              <blockquote className="rounded-md border border-zinc-700 bg-zinc-950/60 p-3 text-zinc-200">{cfd.riskWarning}</blockquote>
              <label className="mt-2 flex items-start gap-2 text-zinc-300">
                <input type="checkbox" checked={read} onChange={(event) => setRead(event.target.checked)} className="mt-0.5 h-3.5 w-3.5 accent-brand-300" />
                I have read this warning and understand that I can lose money rapidly when trading CFDs.
              </label>
              <Button
                size="sm"
                className="mt-2"
                disabled={busy || !read}
                onClick={() => void save({ acceptCfdRisk: true, version: cfd.riskWarningVersion })}
              >
                {busy ? "Saving…" : "Accept and continue"}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
