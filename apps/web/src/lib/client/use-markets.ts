"use client";

import { useCallback, useEffect, useState } from "react";
import type { MarketView } from "../server/markets-flows";

export type { MarketView };

export type MarketsState = {
  markets: MarketView[];
  assetClassLabels: Record<string, string>;
  cfd: {
    enabled: boolean;
    country: string | null;
    allowedInCountry: boolean;
    riskAccepted: boolean;
    riskWarning: string;
    riskWarningVersion: number;
  };
};

type Status =
  | { name: "loading" }
  | { name: "error"; message: string }
  | { name: "ready"; data: MarketsState };

async function request(method: "GET" | "POST", body?: unknown): Promise<MarketsState> {
  const response = await fetch("/api/account/markets", {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const result = (await response.json().catch(() => ({}))) as MarketsState & { error?: string };
  if (!response.ok) throw new Error(result.error ?? `Request failed (HTTP ${response.status}).`);
  return result;
}

/** The markets this user can choose from, plus their CFD access, kept in one place. */
export function useMarkets() {
  const [status, setStatus] = useState<Status>({ name: "loading" });

  const reload = useCallback(async () => {
    try {
      setStatus({ name: "ready", data: await request("GET") });
    } catch (cause) {
      setStatus({ name: "error", message: cause instanceof Error ? cause.message : "Could not load markets." });
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  /** Saves a change; throws with the server's message so the caller can show it. */
  const update = useCallback(async (body: { country?: string; acceptCfdRisk?: true; version?: number }) => {
    const data = await request("POST", body);
    setStatus({ name: "ready", data });
    return data;
  }, []);

  return { status, reload, update };
}

/** True when every selected market can be used now (FX always can). */
export function cfdAccessReady(state: MarketsState) {
  return state.cfd.enabled && state.cfd.allowedInCountry && state.cfd.riskAccepted;
}
