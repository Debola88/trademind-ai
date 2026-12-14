"use client";

import { useEffect, useState } from "react";
import type { MeasuredCost } from "@trademind/shared/execution/costs";

/**
 * The slippage the user's own broker fills show, per market (empty for
 * accounts without enough fills, or on the Free plan: the report is Pro).
 */
export function useOwnCosts(): MeasuredCost[] {
  const [markets, setMarkets] = useState<MeasuredCost[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/execution/costs", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { markets?: MeasuredCost[] } | null) => {
        if (!cancelled && body && Array.isArray(body.markets)) setMarkets(body.markets);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  return markets;
}
