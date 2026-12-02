"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { strategiesApi, type Deployment } from "./strategies-api";

// The strategy the signed-in pages follow (Overview, Technical Signals, Market
// Analysis): one of the user's running strategies, or CorraTrade's official
// strategy as a reference. The choice is remembered in this browser; without
// one, the most recently started running strategy is shown.

export const OFFICIAL_FOCUS = "official";
const STORAGE_KEY = "corratrade:strategy-focus";

export type StrategyFocus =
  | { kind: "official" }
  | { kind: "deployment"; deployment: Deployment };

/** Running strategies (active or paused, not stopped), newest first. */
function runningOf(deployments: Deployment[]) {
  return deployments
    .filter((deployment) => deployment.status !== "stopped")
    .sort((a, b) => b.activatedAt.localeCompare(a.activatedAt));
}

export function useStrategyFocus() {
  const [deployments, setDeployments] = useState<Deployment[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const overview = await strategiesApi.overview();
      const all = [
        ...overview.strategies.flatMap((row) => (row.deployment ? [row.deployment] : [])),
        ...overview.orphanedDeployments.map((item) => item.deployment),
      ];
      setDeployments(runningOf(all));
    } catch {
      // Without the list the pages fall back to the official strategy.
      setDeployments([]);
    }
  }, []);

  useEffect(() => {
    setChosen(window.localStorage.getItem(STORAGE_KEY));
    void load();
  }, [load]);

  const choose = useCallback((value: string) => {
    setChosen(value);
    window.localStorage.setItem(STORAGE_KEY, value);
  }, []);

  const focus: StrategyFocus | null = useMemo(() => {
    if (deployments === null) return null;
    if (chosen === OFFICIAL_FOCUS) return { kind: "official" };
    const picked = deployments.find((deployment) => deployment.id === chosen) ?? deployments[0];
    return picked ? { kind: "deployment", deployment: picked } : { kind: "official" };
  }, [deployments, chosen]);

  return {
    /** null while loading. */
    focus,
    running: deployments ?? [],
    choose,
    reload: load,
  };
}
