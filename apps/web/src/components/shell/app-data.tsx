"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { PageId, Signal } from "@trademind/shared/trademind-types";
import { useAccount } from "@/lib/client/use-account";
import { usePaperTrades } from "@/lib/client/use-paper-trades";
import { useStrategyFocus } from "@/lib/client/use-strategy-focus";
import type { OfficialStrategyMode } from "@/lib/official-signals/build-signal";
import { useOfficialSignals } from "@/lib/official-signals/use-official-signals";
import { useOfficialStrategySettings } from "@/lib/official-signals/use-official-strategy-settings";
import { PAGES_WITHOUT_MARKET_FEED, pageForPath, pageRouteMap } from "./navigation";

const TOAST_MS = 3500;

/**
 * Everything the signed-in pages share, loaded once by the layout and kept
 * while the user moves between pages: the account, the official strategy's
 * signals and settings, paper trades, the chart's pair and timeframe, and the
 * signal list's filter. Newer pages load their own data and do not use this.
 */
function useAppDataValue() {
  const router = useRouter();
  const page: PageId = pageForPath(usePathname());
  const [notice, setNotice] = useState("");
  const [selectedSignal, setSelectedSignal] = useState<Signal | null>(null);

  // Overview and Market Analysis share the chart's pair and timeframe.
  const [pair, setPair] = useState("EUR/USD");
  const [timeframe, setTimeframe] = useState("1H");
  const [signalFilter, setSignalFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState("30D");

  const notify = useCallback((message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), TOAST_MS);
  }, []);

  const go = useCallback(
    (next: PageId) => {
      setSelectedSignal(null);
      setNotice("");
      router.push(pageRouteMap[next]);
    },
    [router],
  );

  const account = useAccount({ onSignOutFailed: setNotice });
  const official = useOfficialStrategySettings();
  // The strategy Overview, Technical Signals and Market Analysis follow. The
  // official strategy's signals load only when it is the one in focus.
  const strategyFocus = useStrategyFocus();
  const officialShown = strategyFocus.focus?.kind === "official";
  const signals = useOfficialSignals({
    enabled: !PAGES_WITHOUT_MARKET_FEED.has(page) && officialShown,
    strategyMode: official.strategyMode,
    maxStopAtrByTimeframe: { H1: official.maxStopAtrH1, H4: official.maxStopAtrH4 },
  });
  const paper = usePaperTrades({ onPaperTradingPage: page === "paper-trading", notify });

  const filteredSignals = useMemo(
    () =>
      signals.signals.filter(
        (signal) =>
          (signalFilter === "ALL" || signal.direction === signalFilter) &&
          `${signal.pair} ${signal.regime}`.toLowerCase().includes(search.toLowerCase()),
      ),
    [signals.signals, signalFilter, search],
  );

  async function requestAiAnalysis(signal: Signal) {
    const analysis = await signals.requestAiAnalysis(signal);
    if (analysis) setSelectedSignal((current) => (current?.pair === signal.pair ? { ...current, aiAnalysis: analysis } : current));
  }

  /** Switching official strategy discards the old strategy's signals and backtest. */
  function switchOfficialStrategy(strategy: OfficialStrategyMode) {
    official.setBacktestRun(null);
    signals.reset();
    official.setSettings((current) => ({ ...current, strategy }));
  }

  return {
    page,
    go,
    notice,
    notify,
    dismissNotice: () => setNotice(""),
    account,
    official,
    switchOfficialStrategy,
    signals,
    filteredSignals,
    requestAiAnalysis,
    selectedSignal,
    setSelectedSignal,
    paper,
    strategyFocus,
    chart: { pair, setPair, timeframe, setTimeframe },
    signalList: { filter: signalFilter, setFilter: setSignalFilter, search, setSearch },
    backtest: { period, setPeriod },
  };
}

export type AppData = ReturnType<typeof useAppDataValue>;

const AppDataContext = createContext<AppData | null>(null);

export function AppDataProvider({ children }: { children: ReactNode }) {
  const value = useAppDataValue();
  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export function useAppData(): AppData {
  const value = useContext(AppDataContext);
  if (!value) throw new Error("useAppData must be used inside the signed-in app layout.");
  return value;
}
