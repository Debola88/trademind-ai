"use client";

import { useEffect, useMemo, useState } from "react";

import { Activity, AlertTriangle, Bell, CandlestickChart, Check, ChevronRight, FileChartColumn, LayoutDashboard, Menu, Search, Settings, ShieldCheck, SlidersHorizontal, Wallet, X, CheckCircle2, RotateCcw, PanelLeftClose, PanelLeftOpen, BrainCircuit, History } from "lucide-react";
import type { BacktestResult } from "@/lib/backtest-engine";
import { useLocalStorageState } from "@/lib/use-local-storage-state";

import { Dashboard } from "@/components/pages/overview-page";
import { MarketAnalysis } from "@/components/pages/market-analysis-page";
import { SignalsPage } from "@/components/pages/signals-page";
import { StrategyBuilder } from "@/components/pages/strategy-builder-page";
import { Backtesting } from "@/components/pages/backtesting-page";
import { PaperTrading } from "@/components/pages/paper-trading-page";
import { TradeHistory } from "@/components/pages/trade-history-page";
import { SettingsPage } from "@/components/pages/settings-page";
import { cx, formatPrice } from "@/components/pages/shared";
import { buildTechnicalSignals } from "@/lib/technical-signals";
import type { MarketCandle, PageId, PaperRiskPolicy, Position, Signal } from "@/lib/trademind-types";


type SavedStrategy = {
  name: string;
  pair: string;
  rules: boolean[];
};

function isSavedStrategy(value: unknown): value is SavedStrategy {
  if (!value || typeof value !== "object") {
    return false;
  }
  const strategy = value as Record<string, unknown>;
  return (
    typeof strategy.name === "string" &&
    typeof strategy.pair === "string" &&
    ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"].includes(strategy.pair) &&
    Array.isArray(strategy.rules) &&
    strategy.rules.length === 5 &&
    strategy.rules.every((rule) => typeof rule === "boolean")
  );
}

function isPositionList(value: unknown): value is Position[] {
  return (
    Array.isArray(value) &&
    value.every(
      (position) =>
        position &&
        typeof position === "object" &&
        typeof position.id === "string" &&
        typeof position.pair === "string" &&
        (position.side === "Long" || position.side === "Short") &&
        typeof position.entry === "string" &&
        typeof position.current === "string" &&
        typeof position.stop === "string" &&
        typeof position.target === "string" &&
        typeof position.pnl === "number" &&
        Number.isFinite(position.pnl) &&
        typeof position.sizeLots === "number" &&
        Number.isFinite(position.sizeLots) &&
        (position.status === "OPEN" || position.status === "CLOSED") &&
        typeof position.openedAt === "string" &&
        (position.closedAt === null || typeof position.closedAt === "string") &&
        typeof position.journal === "string",
    )
  );
}

function isPaperRiskPolicy(value: unknown): value is PaperRiskPolicy {
  return (
    !!value &&
    typeof value === "object" &&
    "accountBalanceUsd" in value &&
    typeof value.accountBalanceUsd === "number" &&
    Number.isFinite(value.accountBalanceUsd) &&
    "maxRiskPercent" in value &&
    typeof value.maxRiskPercent === "number" &&
    Number.isFinite(value.maxRiskPercent) &&
    "maxRiskUsd" in value &&
    typeof value.maxRiskUsd === "number" &&
    Number.isFinite(value.maxRiskUsd)
  );
}

function isMarketCandleList(value: unknown): value is MarketCandle[] {
  return (
    Array.isArray(value) &&
    value.every(
      (candle) =>
        candle &&
        typeof candle === "object" &&
        typeof candle.time === "string" &&
        [candle.open, candle.high, candle.low, candle.close].every(
          (price) => typeof price === "number" && Number.isFinite(price) && price > 0,
        ) &&
        candle.high >= Math.max(candle.open, candle.close, candle.low) &&
        candle.low <= Math.min(candle.open, candle.close, candle.high),
    )
  );
}

function isBacktestResult(value: unknown): value is BacktestResult {
  if (!value || typeof value !== "object") {
    return false;
  }
  const result = value as Record<string, unknown>;
  return (
    typeof result.source === "string" &&
    typeof result.strategyName === "string" &&
    Array.isArray(result.enabledRules) &&
    result.enabledRules.length === 5 &&
    result.enabledRules.every((rule) => typeof rule === "boolean") &&
    typeof result.symbol === "string" &&
    typeof result.interval === "string" &&
    typeof result.requestedDays === "number" &&
    Number.isFinite(result.requestedDays) &&
    result.requestedDays > 0 &&
    typeof result.startTime === "string" &&
    typeof result.endTime === "string" &&
    typeof result.candleCount === "number" &&
    Number.isFinite(result.candleCount) &&
    typeof result.inSampleCandleCount === "number" &&
    Number.isFinite(result.inSampleCandleCount) &&
    typeof result.outOfSampleStartTime === "string" &&
    typeof result.outOfSampleCandleCount === "number" &&
    Number.isFinite(result.outOfSampleCandleCount) &&
    typeof result.startingBalance === "number" &&
    Number.isFinite(result.startingBalance) &&
    typeof result.endingBalance === "number" &&
    Number.isFinite(result.endingBalance) &&
    typeof result.endingEquity === "number" &&
    Number.isFinite(result.endingEquity) &&
    typeof result.commissionPaidUsd === "number" &&
    Number.isFinite(result.commissionPaidUsd) &&
    typeof result.commissionPerLotPerSideUsd === "number" &&
    Number.isFinite(result.commissionPerLotPerSideUsd) &&
    typeof result.spreadPips === "number" &&
    Number.isFinite(result.spreadPips) &&
    result.spreadPips >= 0 &&
    typeof result.slippagePips === "number" &&
    Number.isFinite(result.slippagePips) &&
    result.slippagePips >= 0 &&
    typeof result.totalReturnPct === "number" &&
    Number.isFinite(result.totalReturnPct) &&
    typeof result.winRatePct === "number" &&
    Number.isFinite(result.winRatePct) &&
    (result.profitFactor === null ||
      (typeof result.profitFactor === "number" &&
        Number.isFinite(result.profitFactor))) &&
    typeof result.maxDrawdownPct === "number" &&
    Number.isFinite(result.maxDrawdownPct) &&
    Array.isArray(result.trades) &&
    result.trades.every(
      (trade) =>
        trade &&
        typeof trade.time === "string" &&
        (trade.side === "Long" || trade.side === "Short") &&
        typeof trade.entry === "number" &&
        Number.isFinite(trade.entry) &&
        typeof trade.exit === "number" &&
        Number.isFinite(trade.exit) &&
        typeof trade.lots === "number" &&
        Number.isFinite(trade.lots) &&
        typeof trade.commissionUsd === "number" &&
        Number.isFinite(trade.commissionUsd) &&
        typeof trade.netR === "number" &&
        Number.isFinite(trade.netR) &&
        typeof trade.pnl === "number" &&
        Number.isFinite(trade.pnl) &&
        typeof trade.unrealizedPnl === "number" &&
        Number.isFinite(trade.unrealizedPnl) &&
        ["Target", "Stop", "Open"].includes(trade.result),
    ) &&
    Array.isArray(result.equityCurve) &&
    result.equityCurve.every(
      (point) =>
        point &&
        typeof point.time === "string" &&
        typeof point.value === "number" &&
        Number.isFinite(point.value),
    )
  );
}

function isOptionalBacktestResult(
  value: unknown,
): value is BacktestResult | null {
  return value === null || isBacktestResult(value);
}

const navGroups = [
  {
    label: "WORKSPACE",
    items: [
      { id: "overview" as const, label: "Overview", icon: LayoutDashboard },
      {
        id: "market-analysis" as const,
        label: "Market Analysis",
        icon: CandlestickChart,
      },
      { id: "ai-signals" as const,       label: "Technical Signals", icon: BrainCircuit },
    ],
  },
  {
    label: "STRATEGY & EXECUTION",
    items: [
      {
        id: "strategy-builder" as const,
        label: "Strategy Builder",
        icon: SlidersHorizontal,
      },
      {
        id: "backtesting" as const,
        label: "Backtesting",
        icon: FileChartColumn,
      },
      { id: "paper-trading" as const, label: "Paper Trading", icon: Wallet },
      { id: "trade-history" as const, label: "Trade History", icon: History },
    ],
  },
  {
    label: "PREFERENCES",
    items: [{ id: "settings" as const, label: "Settings", icon: Settings }],
  },
];

export default function TradeMindApp() {
  const [page, setPage] = useState<PageId>("overview");
  const [mobileNav, setMobileNav] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [timeframe, setTimeframe] = useState("1H");
  const [pair, setPair] = useState("EUR/USD");
  const [signals, setSignals] = useState<Signal[]>([]);
  const [signalsLoading, setSignalsLoading] = useState(true);
  const [signalsError, setSignalsError] = useState<string | null>(null);
  const [signalFilter, setSignalFilter] = useState("ALL");
  const [selectedSignal, setSelectedSignal] = useState<Signal | null>(null);
  const [positions, setPositions] = useState<Position[]>([]);
  const [paperRiskPolicy, setPaperRiskPolicy] =
    useState<PaperRiskPolicy | null>(null);
  const [paperTradesError, setPaperTradesError] = useState<string | null>(null);
  const [savedStrategy, setSavedStrategy, strategyStorageError] =
    useLocalStorageState<SavedStrategy>(
      "trademind.strategy.v2",
      {
        name: "London Momentum Pullback",
        pair: "EUR/USD",
        rules: [true, true, true, false, true],
      },
      isSavedStrategy,
    );
  const [backtestRun, setBacktestRun, backtestStorageError] =
    useLocalStorageState<BacktestResult | null>(
      "trademind.latest-backtest.v6",
      null,
      isOptionalBacktestResult,
    );
  const [period, setPeriod] = useState("30D");
  const [search, setSearch] = useState("");
  const [tradeSide, setTradeSide] = useState<"BUY" | "SELL">("BUY");
  const [tradePair, setTradePair] = useState("EUR/USD");
  const [tradeSize, setTradeSize] = useState("0.10");
  const [tradeEntry, setTradeEntry] = useState("");
  const [tradeStop, setTradeStop] = useState("");
  const [tradeTarget, setTradeTarget] = useState("");
  const [notice, setNotice] = useState("");
  const persistenceError = strategyStorageError ?? backtestStorageError;

  const filteredSignals = useMemo(
    () =>
      signals.filter(
        (s) =>
          (signalFilter === "ALL" || s.direction === signalFilter) &&
          `${s.pair} ${s.regime}`.toLowerCase().includes(search.toLowerCase()),
      ),
    [signals, signalFilter, search],
  );

  useEffect(() => {
    let active = true;
    async function refreshSignals() {
      const pairs = ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"];
      const candleSets: Record<string, MarketCandle[]> = {};
      const errors: string[] = [];
      await Promise.all(pairs.map(async (symbol) => {
        try {
          const response = await fetch(
            `/api/market?${new URLSearchParams({ symbol, timeframe: "1H" })}`,
            { cache: "no-store" },
          );
          const payload: unknown = await response.json();
          if (!response.ok || !payload || typeof payload !== "object" || !("candles" in payload) || !isMarketCandleList(payload.candles)) {
            const message = payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
              ? payload.error
              : `Unable to load ${symbol} candles.`;
            throw new Error(message);
          }
          candleSets[symbol] = payload.candles;
        } catch (error) {
          const message =
            error instanceof Error ? error.message : "Unknown data error.";
          errors.push(`${symbol}: ${message}`);
        }
      }));
      if (active) {
        setSignals(buildTechnicalSignals(candleSets, savedStrategy.rules));
        setSignalsError(
          errors.length === 0
            ? null
            : Object.keys(candleSets).length === 0
              ? `No pair data loaded. ${errors.join(" ")}`
              : `Partial signal data: ${errors.join(" ")} Showing results only for pairs that loaded successfully.`,
        );
        setSignalsLoading(false);
      }
    }
    void refreshSignals();
    const interval = window.setInterval(() => void refreshSignals(), 15 * 60 * 1000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [savedStrategy.rules]);

  useEffect(() => {
    let active = true;
    async function refreshPaperTrades() {
      try {
        const response = await fetch("/api/paper-trades", { cache: "no-store" });
        const payload: unknown = await response.json();
        if (
          !response.ok ||
          !payload ||
          typeof payload !== "object" ||
          !("trades" in payload) ||
          !isPositionList(payload.trades) ||
          !("riskPolicy" in payload) ||
          !isPaperRiskPolicy(payload.riskPolicy)
        ) {
          const message =
            payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
              ? payload.error
              : "Paper-trade storage returned an invalid response.";
          throw new Error(message);
        }
        if (active) {
          setPositions(payload.trades);
          setPaperRiskPolicy(payload.riskPolicy);
          setPaperTradesError(null);
        }
      } catch (error) {
        if (active) {
          setPaperTradesError(error instanceof Error ? error.message : "Paper-trade storage is unavailable.");
        }
      }
    }
    void refreshPaperTrades();
    const interval = window.setInterval(() => void refreshPaperTrades(), 30_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  const pageTitle: Record<PageId, string> = {
    overview: "Overview",
    "market-analysis": "Market Analysis",
    "ai-signals": "Technical Signals",
    "strategy-builder": "Strategy Builder",
    backtesting: "Backtesting",
    "paper-trading": "Paper Trading",
    "trade-history": "Trade History",
    settings: "Settings",
  };

  function go(next: PageId) {
    setPage(next);
    setMobileNav(false);
    setSelectedSignal(null);
    setNotice("");
  }
  function notify(message: string) {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 3500);
  }
  function acceptSignal(signal: Signal) {
    if (signal.direction === "WAIT") {
      notify(
        "This setup is waiting for confirmation and cannot be accepted yet.",
      );
      return;
    }

    setSelectedSignal(null);
    setTradePair(signal.pair);
    setTradeSide(signal.direction);
    setTradeEntry(formatPrice(signal.pair, signal.entry));
    setTradeStop(formatPrice(signal.pair, signal.stop));
    setTradeTarget(formatPrice(signal.pair, signal.target));
    go("paper-trading");
    notify(
      signal.pair +
        " candidate loaded with levels calculated from the latest stored candle.",
    );
  }

  async function placePaperTrade() {
    const entry = Number(tradeEntry);
    const stop = Number(tradeStop);
    const target = Number(tradeTarget);
    const size = Number(tradeSize);

    if (
      ![entry, stop, target, size].every(Number.isFinite) ||
      entry <= 0 ||
      stop <= 0 ||
      target <= 0 ||
      size <= 0
    ) {
      notify("Enter valid positive order values.");
      return;
    }

    if (
      tradeSide === "BUY"
        ? !(stop < entry && target > entry)
        : !(stop > entry && target < entry)
    ) {
      notify(
        "Check the order levels: stop loss and take profit must be on the correct side of entry.",
      );
      return;
    }

    try {
      const response = await fetch("/api/paper-trades", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: tradePair,
          side: tradeSide === "BUY" ? "Long" : "Short",
          sizeLots: size,
          entry,
          stop,
          target,
        }),
      });
      const payload: unknown = await response.json();
      if (
        !response.ok ||
        !payload ||
        typeof payload !== "object" ||
        !("trades" in payload) ||
        !isPositionList(payload.trades) ||
        !("riskPolicy" in payload) ||
        !isPaperRiskPolicy(payload.riskPolicy)
      ) {
        throw new Error(payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string" ? payload.error : "Paper trade could not be saved.");
      }
      setPositions(payload.trades);
      setPaperRiskPolicy(payload.riskPolicy);
      notify(`Paper trade saved for ${tradePair}. No real order was sent.`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Paper trade could not be saved.");
    }
  }

  async function updatePaperTrade(
    id: string,
    action: "close" | "journal",
    journal?: string,
  ) {
    try {
      const response = await fetch("/api/paper-trades", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action, ...(journal === undefined ? {} : { journal }) }),
      });
      const payload: unknown = await response.json();
      if (!response.ok || !payload || typeof payload !== "object" || !("trades" in payload) || !isPositionList(payload.trades)) {
        throw new Error(payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string" ? payload.error : "Paper trade could not be updated.");
      }
      setPositions(payload.trades);
      notify(action === "close" ? "Paper trade closed or settled against the latest completed stored candle." : "Journal entry saved.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Paper trade could not be updated.");
    }
  }

  return (
    <div className="app-shell">
      {mobileNav && (
        <button
          aria-label="Close navigation overlay"
          className="mobile-scrim"
          onClick={() => setMobileNav(false)}
        />
      )}
      <aside
        className={cx(
          "sidebar",
          collapsed && "sidebar-collapsed",
          mobileNav && "sidebar-mobile-open",
        )}
      >
        <div className="brand-row">
          <div className="brand-mark">
            <Activity size={19} />
          </div>
          {!collapsed && (
            <div className="brand-copy">
              <strong>
                TradeMind <span>AI</span>
              </strong>
              <small>FOREX INTELLIGENCE</small>
            </div>
          )}
          <button
            className="icon-button sidebar-collapse"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setCollapsed((v) => !v)}
          >
            {collapsed ? (
              <PanelLeftOpen size={16} />
            ) : (
              <PanelLeftClose size={16} />
            )}
          </button>
        </div>
        <div className="sidebar-scroll">
          {navGroups.map((group) => (
            <div className="nav-group" key={group.label}>
              {!collapsed && <div className="nav-label">{group.label}</div>}
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    title={collapsed ? item.label : undefined}
                    onClick={() => go(item.id)}
                    className={cx("nav-item", page === item.id && "active")}
                  >
                    <Icon size={17} />
                    {!collapsed && <span>{item.label}</span>}
                    {!collapsed && page === item.id && (
                      <span className="active-indicator" />
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        {!collapsed && (
          <div className="sidebar-bottom">
            <div className="feed-card">
              <div className="feed-heading">
                <span className="status-dot" />
                <span>SIMULATION ENVIRONMENT</span>
              </div>
              <div className="feed-line">
                <span>Data source</span>
                <strong>Stored market candles</strong>
              </div>
              <div className="feed-line">
                <span>Connection</span>
                <strong className="green">Local UI</strong>
              </div>
              <div className="feed-line">
                <span>Execution</span>
                <strong>Disabled</strong>
              </div>
            </div>
            <div className="profile-row">
              <div className="avatar">AV</div>
              <div className="profile-copy">
                <strong>Adebola Vance</strong>
                <small>Quantitative Trader</small>
              </div>
              <button
                className="icon-button"
                aria-label="Open settings"
                onClick={() => go("settings")}
              >
                <Settings size={16} />
              </button>
            </div>
          </div>
        )}
      </aside>

      <div className={cx("main-shell", collapsed && "main-shell-collapsed")}>
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="icon-button mobile-menu"
              aria-label="Open navigation"
              onClick={() => setMobileNav(true)}
            >
              <Menu size={19} />
            </button>
            <div className="breadcrumbs">
              <span>Workspace</span>
              <ChevronRight size={14} />
              <strong>{pageTitle[page]}</strong>
            </div>
          </div>
          <div className="topbar-actions">
            <div className="market-open">
              <span className="status-dot" />
              <span>PAPER SESSION</span>
            </div>
            <div className="topbar-divider" />
            <button
              className="icon-button"
              aria-label="Search"
              onClick={() => {
                const el = document.getElementById("global-search");
                el?.focus();
              }}
            >
              <Search size={17} />
            </button>
            <button
              className="icon-button notification-button"
              aria-label="Notifications"
              onClick={() => notify("You are all caught up.")}
            >
              <Bell size={17} />
              <i />
            </button>
            <div className="topbar-avatar">AV</div>
          </div>
        </header>
        <main className="content-area">
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                <span className="eyebrow-line" />
                {page === "overview"
                  ? "MARKET INTELLIGENCE / DAILY BRIEF"
                  : "TRADEMIND AI / WORKSPACE"}
              </div>
              <h1>
                {page === "overview"
                  ? "Good afternoon, Trader"
                  : pageTitle[page]}
              </h1>
              <p>
                {page === "overview"
                  ? "Your market intelligence and strategy overview."
                  : pageDescriptions[page]}
              </p>
            </div>
            <div className="heading-actions">
              <span className="demo-pill">
                <span className="status-dot" /> PAPER SIMULATION
              </span>
              <button
                className="button secondary-button"
                onClick={() => window.location.reload()}
              >
                <RotateCcw size={14} /> Refresh
              </button>
            </div>
          </div>
          {notice && (
            <div role="status" className="toast">
              <CheckCircle2 size={16} />
              {notice}
              <button
                onClick={() => setNotice("")}
                aria-label="Dismiss message"
              >
                <X size={15} />
              </button>
            </div>
          )}
          {persistenceError && (
            <div role="alert" className="notice-box">
              <AlertTriangle size={17} />
              <p>{persistenceError}</p>
            </div>
          )}
          {paperTradesError && (
            <div role="alert" className="notice-box">
              <AlertTriangle size={17} />
              <p>{paperTradesError}</p>
            </div>
          )}
          {page === "overview" && (
            <Dashboard
              go={go}
              timeframe={timeframe}
              setTimeframe={setTimeframe}
              pair={pair}
              setPair={setPair}
              signals={signals}
              setSelectedSignal={setSelectedSignal}
              positions={positions.filter((position) => position.status === "OPEN")}
              backtestRun={backtestRun}
            />
          )}
          {page === "market-analysis" && (
            <MarketAnalysis
              pair={pair}
              setPair={setPair}
              timeframe={timeframe}
              setTimeframe={setTimeframe}
              signal={signals.find((item) => item.pair === pair)}
            />
          )}
          {page === "ai-signals" && (
            <SignalsPage
              signals={filteredSignals}
              filter={signalFilter}
              setFilter={setSignalFilter}
              search={search}
              setSearch={setSearch}
              onSelect={setSelectedSignal}
              loading={signalsLoading}
              error={signalsError}
            />
          )}
          {page === "strategy-builder" && (
            <StrategyBuilder
              name={savedStrategy.name}
              setName={(name) =>
                setSavedStrategy((current) => ({ ...current, name }))
              }
              rules={savedStrategy.rules}
              pair={savedStrategy.pair}
              setPair={(pair) =>
                setSavedStrategy((current) => ({ ...current, pair }))
              }
              setRules={(rules) =>
                setSavedStrategy((current) => ({
                  ...current,
                  rules:
                    typeof rules === "function"
                      ? rules(current.rules)
                      : rules,
                }))
              }
              go={go}
              notify={notify}
              paperRiskPolicy={paperRiskPolicy}
            />
          )}
          {page === "backtesting" && (
            <Backtesting
              run={backtestRun}
              setRun={setBacktestRun}
              period={period}
              setPeriod={setPeriod}
              rules={savedStrategy.rules}
              strategyName={savedStrategy.name}
              strategyPair={savedStrategy.pair}
            />
          )}
          {page === "paper-trading" && (
            <PaperTrading
              positions={positions.filter((position) => position.status === "OPEN")}
              side={tradeSide}
              setSide={setTradeSide}
              pair={tradePair}
              setPair={setTradePair}
              size={tradeSize}
              setSize={setTradeSize}
              entry={tradeEntry}
              setEntry={setTradeEntry}
              stop={tradeStop}
              setStop={setTradeStop}
              target={tradeTarget}
              setTarget={setTradeTarget}
              riskPolicy={paperRiskPolicy}
              onPlace={placePaperTrade}
              onClose={(id) => void updatePaperTrade(id, "close")}
              onJournal={(id, journal) => void updatePaperTrade(id, "journal", journal)}
            />
          )}
          {page === "trade-history" && (
            <TradeHistory
              positions={positions}
              onJournal={(id, journal) => void updatePaperTrade(id, "journal", journal)}
            />
          )}
          {page === "settings" && <SettingsPage />}
        </main>
        <footer className="app-footer">
          <span>
            TradeMind AI <b>•</b> MVP prototype
          </span>
          <span>
            <ShieldCheck size={13} /> Simulated environment · Not financial
            advice
          </span>
        </footer>
      </div>
      {selectedSignal && (
        <SignalModal
          signal={selectedSignal}
          onClose={() => setSelectedSignal(null)}
          onAccept={() => acceptSignal(selectedSignal)}
          onReject={() => {
            setSignals((s) => s.filter((item) => item !== selectedSignal));
            setSelectedSignal(null);
            notify("Signal removed from your active review list.");
          }}
        />
      )}
    </div>
  );
}

const pageDescriptions: Record<PageId, string> = {
  overview: "Your market intelligence and strategy overview.",
  "market-analysis":
    "Explore price action, technical context, and model interpretation.",
  "ai-signals":
    "Review candidate setups, evidence, and human strategy alignment.",
  "strategy-builder":
    "Define the rules that govern when a model signal can become a setup.",
  backtesting:
    "Evaluate strategy behavior against historical data assumptions.",
  "paper-trading":
    "Practice execution in a simulated environment. No real orders are sent.",
  "trade-history":
    "Review simulated outcomes and understand your decision patterns.",
  settings: "Configure your workspace preferences and safety defaults.",
};

function SignalModal({
  signal,
  onClose,
  onAccept,
  onReject,
}: {
  signal: Signal;
  onClose: () => void;
  onAccept: () => void;
  onReject: () => void;
}) {
  return (
    <div
      className="modal-scrim"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className="signal-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="signal-modal-title"
      >
        <div className="modal-header">
          <div>
            <span
              className={cx("direction-pill", signal.direction.toLowerCase())}
            >
              {signal.direction} CANDIDATE
            </span>
            <h2 id="signal-modal-title">
              {signal.pair} <span>{signal.timeframe}</span>
            </h2>
          </div>
          <button
            className="icon-button"
            aria-label="Close signal details"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>
        <div className="modal-prob">
          <div>
          <span>REAL CANDLE INDICATORS · RSI (14)</span>
          <strong>{signal.rsi14.toFixed(1)}</strong>
          </div>
          <div className="modal-progress">
          <span style={{ width: `${Math.min(signal.rsi14, 100)}%` }} />
          </div>
        </div>
        <p className="modal-note">{signal.note}</p>
        <div className="modal-facts">
          <div>
            <span>Market regime</span>
            <strong>{signal.regime}</strong>
          </div>
          <div>
            <span>EMA20 / EMA50</span>
            <strong>{signal.ema20.toFixed(5)} / {signal.ema50.toFixed(5)}</strong>
          </div>
          <div>
            <span>Price / ATR (14)</span>
            <strong>{signal.price.toFixed(5)} / {signal.atr14.toFixed(5)}</strong>
          </div>
        </div>
        <div className="notice-box">
          <AlertTriangle size={17} />
          <p>
            This rule-based candidate is computed from historical candles, not a
            forecast or verified probability. Review risk and data freshness.
          </p>
        </div>
        <div className="modal-actions">
          <button className="button secondary-button" onClick={onReject}>
            Reject
          </button>
          <button
            className="button primary-button"
            disabled={signal.direction === "WAIT"}
            onClick={onAccept}
          >
            {signal.direction === "WAIT"
              ? "Await confirmation"
              : "Load paper order"}{" "}
            <ChevronRight size={15} />
          </button>
        </div>
      </section>
    </div>
  );
}
