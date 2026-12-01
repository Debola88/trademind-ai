"use client";

import { useMarkets } from "@/lib/client/use-markets";
import { CfdAccess } from "../markets/cfd-access";
import { countryName } from "../markets/countries";
import { PanelTitle } from "../pages/shared";

/** Settings → Markets: country of residence and CFD access. Hidden while CFDs are off. */
export function MarketsPanel() {
  const { status, reload, update } = useMarkets();

  if (status.name === "ready" && !status.data.cfd.enabled) return null;

  return (
    <section className="panel" aria-label="Markets">
      <PanelTitle title="Markets" subtitle="Country of residence and access to CFD markets" />
      {status.name === "loading" && <div className="mt-3 h-14 animate-pulse rounded-md bg-zinc-800/50" aria-label="Loading" />}
      {status.name === "error" && (
        <div className="mt-3 flex items-center justify-between gap-3 text-xs text-rose-200">
          <p role="alert">{status.message}</p>
          <button type="button" className="secondary-button" onClick={() => void reload()}>Retry</button>
        </div>
      )}
      {status.name === "ready" && (
        <>
          <div className="settings-info">
            <span>Country of residence</span>
            <strong>{countryName(status.data.cfd.country) ?? "Not set"}</strong>
          </div>
          <div className="settings-info">
            <span>CFD markets</span>
            <strong className={status.data.cfd.allowedInCountry && status.data.cfd.riskAccepted ? "text-emerald-300" : undefined}>
              {status.data.cfd.allowedInCountry && status.data.cfd.riskAccepted ? "Available" : "Not set up"}
            </strong>
          </div>
          <div className="mt-3">
            <CfdAccess state={status.data} update={update} variant="settings" />
          </div>
        </>
      )}
    </section>
  );
}
