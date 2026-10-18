"use client";

import { useMemo, useState } from "react";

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
import { cx, formatPrice, getDemoOrderDefaults } from "@/components/pages/shared";
import type { PageId, Position, Signal } from "@/lib/trademind-types";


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
    strategy.rules.length === 6 &&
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
        typeof position.pair === "string" &&
        (position.side === "Long" || position.side === "Short") &&
        typeof position.entry === "string" &&
        typeof position.current === "string" &&
        typeof position.stop === "string" &&
        typeof position.target === "string" &&
        typeof position.pnl === "number" &&
        Number.isFinite(position.pnl),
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
    typeof result.symbol === "string" &&
    typeof result.interval === "string" &&
    typeof result.requestedDays === "number" &&
    [7, 30, 90].includes(result.requestedDays) &&
    typeof result.startTime === "string" &&
    typeof result.endTime === "string" &&
    typeof result.candleCount === "number" &&
    Number.isFinite(result.candleCount) &&
    typeof result.startingBalance === "number" &&
    Number.isFinite(result.startingBalance) &&
    typeof result.endingBalance === "number" &&
    Number.isFinite(result.endingBalance) &&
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
        typeof trade.netR === "number" &&
        Number.isFinite(trade.netR) &&
        typeof trade.pnl === "number" &&
        Number.isFinite(trade.pnl) &&
        ["Target", "Stop", "End of data"].includes(trade.result),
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
      { id: "ai-signals" as const, label: "AI Signals", icon: BrainCircuit },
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

const initialSignals: Signal[] = [
  {
    pair: "EUR/USD",
    direction: "BUY",
    probability: 72,
    timeframe: "1H",
    passed: 4,
    total: 5,
    rr: "1:2.0",
    regime: "Trending",
    note: "Bullish higher-timeframe structure with positive momentum. Price is approaching a resistance area; confirmation is still required.",
    time: "2 min ago",
  },
  {
    pair: "GBP/USD",
    direction: "WAIT",
    probability: 58,
    timeframe: "15m",
    passed: 2,
    total: 5,
    rr: "—",
    regime: "Ranging",
    note: "Mixed short-term momentum. Wait for a confirmed break from the current range.",
    time: "8 min ago",
  },
  {
    pair: "USD/JPY",
    direction: "SELL",
    probability: 67,
    timeframe: "4H",
    passed: 3,
    total: 5,
    rr: "1:2.2",
    regime: "Trending",
    note: "Bearish momentum is building, but the entry condition has not fully confirmed.",
    time: "14 min ago",
  },
  {
    pair: "AUD/USD",
    direction: "WAIT",
    probability: 54,
    timeframe: "1H",
    passed: 2,
    total: 5,
    rr: "—",
    regime: "Volatile",
    note: "Volatility is elevated. Avoid forcing an entry until price structure becomes clearer.",
    time: "21 min ago",
  },
];

const initialPositions: Position[] = [
  {
    pair: "EUR/USD",
    side: "Long",
    entry: "1.08380",
    current: "1.08426",
    stop: "1.08150",
    target: "1.08840",
    pnl: 46.2,
  },
  {
    pair: "GBP/USD",
    side: "Short",
    entry: "1.27140",
    current: "1.27082",
    stop: "1.27400",
    target: "1.26620",
    pnl: 78.3,
  },
];

export default function TradeMindApp() {
  const [page, setPage] = useState<PageId>("overview");
  const [mobileNav, setMobileNav] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [timeframe, setTimeframe] = useState("1H");
  const [pair, setPair] = useState("EUR/USD");
  const [signals, setSignals] = useState(initialSignals);
  const [signalFilter, setSignalFilter] = useState("ALL");
  const [selectedSignal, setSelectedSignal] = useState<Signal | null>(null);
  const [positions, setPositions, positionsStorageError] =
    useLocalStorageState<Position[]>(
      "trademind.paper-positions.v1",
      initialPositions,
      isPositionList,
    );
  const [savedStrategy, setSavedStrategy, strategyStorageError] =
    useLocalStorageState<SavedStrategy>(
      "trademind.strategy.v1",
      {
        name: "London Momentum Pullback",
        pair: "EUR/USD",
        rules: [true, true, true, false, true, true],
      },
      isSavedStrategy,
    );
  const [backtestRun, setBacktestRun, backtestStorageError] =
    useLocalStorageState<BacktestResult | null>(
      "trademind.latest-backtest.v1",
      null,
      isOptionalBacktestResult,
    );
  const [period, setPeriod] = useState("30D");
  const [search, setSearch] = useState("");
  const [tradeSide, setTradeSide] = useState<"BUY" | "SELL">("BUY");
  const [tradePair, setTradePair] = useState("EUR/USD");
  const [tradeSize, setTradeSize] = useState("0.10");
  const [tradeEntry, setTradeEntry] = useState("1.08426");
  const [tradeStop, setTradeStop] = useState("1.08150");
  const [tradeTarget, setTradeTarget] = useState("1.08840");
  const [notice, setNotice] = useState("");
  const persistenceError =
    positionsStorageError ?? strategyStorageError ?? backtestStorageError;

  const filteredSignals = useMemo(
    () =>
      signals.filter(
        (s) =>
          (signalFilter === "ALL" || s.direction === signalFilter) &&
          `${s.pair} ${s.regime}`.toLowerCase().includes(search.toLowerCase()),
      ),
    [signals, signalFilter, search],
  );

  const pageTitle: Record<PageId, string> = {
    overview: "Overview",
    "market-analysis": "Market Analysis",
    "ai-signals": "AI Signals",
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

    const defaults = getDemoOrderDefaults(signal.pair, signal.direction);
    setSelectedSignal(null);
    setTradePair(signal.pair);
    setTradeSide(signal.direction);
    setTradeEntry(defaults.entry);
    setTradeStop(defaults.stop);
    setTradeTarget(defaults.target);
    go("paper-trading");
    notify(
      signal.pair +
        " candidate loaded with illustrative order levels. No live quote was requested.",
    );
  }

  function placePaperTrade() {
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

    setPositions((current) => [
      {
        pair: tradePair,
        side: tradeSide === "BUY" ? "Long" : "Short",
        entry: formatPrice(tradePair, entry),
        current: formatPrice(tradePair, entry),
        stop: formatPrice(tradePair, stop),
        target: formatPrice(tradePair, target),
        pnl: 0,
      },
      ...current,
    ]);
    notify(
      "Simulated " +
        tradeSide +
        " order created for " +
        tradePair +
        ". No real order was sent.",
    );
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
                <strong>Illustrative demo</strong>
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
                <strong>Demo Trader</strong>
                <small>Paper account</small>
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
              <span>DEMO SESSION</span>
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
            <div className="topbar-avatar">DT</div>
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
                <span className="status-dot" /> SIMULATED DATA
              </span>
              <button
                className="button secondary-button"
                onClick={() =>
                  notify("Dashboard data refreshed from local demo fixtures.")
                }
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
          {page === "overview" && (
            <Dashboard
              go={go}
              timeframe={timeframe}
              setTimeframe={setTimeframe}
              pair={pair}
              setPair={setPair}
              signals={signals}
              setSelectedSignal={setSelectedSignal}
              positions={positions}
              period={period}
              setPeriod={setPeriod}
            />
          )}
          {page === "market-analysis" && (
            <MarketAnalysis
              pair={pair}
              setPair={setPair}
              timeframe={timeframe}
              setTimeframe={setTimeframe}
              notify={notify}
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
              positions={positions}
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
              onPlace={placePaperTrade}
              notify={notify}
            />
          )}
          {page === "trade-history" && <TradeHistory positions={positions} />}
          {page === "settings" && <SettingsPage notify={notify} />}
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
            <span>MODEL PROBABILITY ESTIMATE</span>
            <strong>{signal.probability}%</strong>
          </div>
          <div className="modal-progress">
            <span style={{ width: `${signal.probability}%` }} />
          </div>
        </div>
        <p className="modal-note">{signal.note}</p>
        <div className="modal-facts">
          <div>
            <span>Market regime</span>
            <strong>{signal.regime}</strong>
          </div>
          <div>
            <span>Strategy rules</span>
            <strong>
              {signal.passed} / {signal.total} passed
            </strong>
          </div>
          <div>
            <span>Illustrative R:R</span>
            <strong>{signal.rr}</strong>
          </div>
        </div>
        <div className="notice-box">
          <AlertTriangle size={17} />
          <p>
            This is a sample signal, not live advice. Model estimates are not
            verified win probabilities. Review all risk conditions before
            trading.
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
