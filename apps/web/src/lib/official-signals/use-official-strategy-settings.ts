"use client";

import { defaultMaxStopAtrByTimeframe } from "@trademind/shared/strategy/trend-pullback";
import type { BacktestResult } from "@/lib/backtest-engine";
import { isOfficialStrategySettings, isOptionalBacktestResult, type OfficialStrategySettings } from "@/lib/client/response-guards";
import { useLocalStorageState } from "@/lib/use-local-storage-state";

/**
 * The classic tools' settings, kept in this browser: which official strategy
 * the Technical Signals page runs, its stop limits, and the latest classic
 * backtest. `storageError` is set when browser storage cannot be used.
 */
export function useOfficialStrategySettings() {
  const [settings, setSettings, settingsError] = useLocalStorageState<OfficialStrategySettings>(
    "trademind.strategy.v2",
    { pair: "EUR/USD", strategy: "trend-pullback" },
    isOfficialStrategySettings,
  );
  const [backtestRun, setBacktestRun, backtestError] = useLocalStorageState<BacktestResult | null>(
    "trademind.latest-backtest.v7",
    null,
    isOptionalBacktestResult,
  );
  return {
    settings,
    setSettings,
    strategyMode: settings.strategy ?? "trend-pullback",
    maxStopAtrH1: settings.maxStopAtrH1 ?? defaultMaxStopAtrByTimeframe.H1,
    maxStopAtrH4: settings.maxStopAtrH4 ?? defaultMaxStopAtrByTimeframe.H4,
    backtestRun,
    setBacktestRun,
    storageError: settingsError ?? backtestError,
  };
}
