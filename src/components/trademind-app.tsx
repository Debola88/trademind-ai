"use client";

import { useEffect, useMemo, useState } from "react";
import type { CSSProperties, ElementType, ReactNode } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  Bell,
  BookOpen,
  CandlestickChart,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Clock3,
  Command,
  Download,
  Eye,
  FileChartColumn,
  Filter,
  Gauge,
  LayoutDashboard,
  Menu,
  MoreHorizontal,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
  Zap,
  CheckCircle2,
  Circle,
  Play,
  RotateCcw,
  Save,
  PanelLeftClose,
  PanelLeftOpen,
  ListFilter,
  ChartNoAxesCombined,
  BrainCircuit,
  FlaskConical,
  History,
  CircleDollarSign,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  BarChart,
  Bar,
  ReferenceLine,
} from "recharts";

type PageId =
  | "overview"
  | "market-analysis"
  | "ai-signals"
  | "strategy-builder"
  | "backtesting"
  | "paper-trading"
  | "trade-history"
  | "settings";
type Signal = {
  pair: string;
  direction: "BUY" | "SELL" | "WAIT";
  probability: number;
  timeframe: string;
  passed: number;
  total: number;
  rr: string;
  regime: string;
  note: string;
  time: string;
};
type Position = {
  pair: string;
  side: "Long" | "Short";
  entry: string;
  current: string;
  stop: string;
  target: string;
  pnl: number;
};

type MarketCandle = {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
};

type MarketDataResponse = {
  symbol: string;
  interval: string;
  source: string;
  updatedAt: string;
  current: number;
  candles: MarketCandle[];
};

type MarketDataState = {
  data: MarketDataResponse | null;
  loading: boolean;
  error: string | null;
};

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

const equityData = [
  { day: "01", value: 10000 },
  { day: "03", value: 10042 },
  { day: "05", value: 10018 },
  { day: "07", value: 10085 },
  { day: "09", value: 10064 },
  { day: "11", value: 10120 },
  { day: "13", value: 10106 },
  { day: "15", value: 10174 },
  { day: "17", value: 10152 },
  { day: "19", value: 10204 },
  { day: "21", value: 10188 },
  { day: "23", value: 10246 },
  { day: "25", value: 10220 },
  { day: "27", value: 10282 },
  { day: "29", value: 10264 },
];

const candles = [
  [54, 210, 230, 188, 204],
  [82, 204, 221, 180, 188],
  [110, 188, 204, 163, 174],
  [138, 174, 194, 154, 187],
  [166, 187, 206, 168, 196],
  [194, 196, 218, 184, 205],
  [222, 205, 214, 174, 181],
  [250, 181, 190, 151, 160],
  [278, 160, 182, 144, 173],
  [306, 173, 192, 157, 165],
  [334, 165, 171, 134, 145],
  [362, 145, 165, 128, 154],
  [390, 154, 178, 147, 169],
  [418, 169, 177, 139, 146],
  [446, 146, 159, 126, 133],
  [474, 133, 149, 116, 143],
  [502, 143, 162, 135, 155],
  [530, 155, 161, 124, 132],
  [558, 132, 146, 110, 119],
  [586, 119, 138, 105, 130],
  [614, 130, 148, 120, 141],
  [642, 141, 150, 119, 128],
  [670, 128, 139, 99, 108],
  [698, 108, 124, 94, 117],
  [726, 117, 132, 105, 126],
  [754, 126, 140, 111, 120],
];

const demoMarketData: Record<
  string,
  { current: string; resistance: string; support: string }
> = {
  "EUR/USD": {
    current: "1.08426",
    resistance: "1.08650",
    support: "1.08200",
  },
  "GBP/USD": {
    current: "1.27120",
    resistance: "1.27400",
    support: "1.26800",
  },
  "USD/JPY": {
    current: "149.820",
    resistance: "150.200",
    support: "149.400",
  },
  "AUD/USD": {
    current: "0.66142",
    resistance: "0.66400",
    support: "0.65900",
  },
};

const demoPairDetails: Record<string, { label: string; symbol: string }> = {
  "EUR/USD": { label: "Euro / US Dollar", symbol: "€" },
  "GBP/USD": { label: "British Pound / US Dollar", symbol: "£" },
  "USD/JPY": { label: "US Dollar / Japanese Yen", symbol: "¥" },
  "AUD/USD": { label: "Australian Dollar / US Dollar", symbol: "A$" },
};

function formatPrice(pair: string, value: number) {
  return value.toFixed(pair.endsWith("JPY") ? 3 : 5);
}

function getDemoOrderDefaults(pair: string, side: "BUY" | "SELL") {
  const market = demoMarketData[pair] ?? demoMarketData["EUR/USD"];
  const entry = Number(market.current);
  const stopDistance =
    pair === "USD/JPY"
      ? 0.3
      : pair === "GBP/USD"
        ? 0.0025
        : pair === "AUD/USD"
          ? 0.0015
          : 0.002;
  const targetDistance =
    pair === "USD/JPY"
      ? 0.6
      : pair === "GBP/USD"
        ? 0.005
        : pair === "AUD/USD"
          ? 0.003
          : 0.004;
  const stop = entry + (side === "BUY" ? -stopDistance : stopDistance);
  const target = entry + (side === "BUY" ? targetDistance : -targetDistance);

  return {
    entry: formatPrice(pair, entry),
    stop: formatPrice(pair, stop),
    target: formatPrice(pair, target),
  };
}

function estimateFxRiskUsd(
  pair: string,
  entry: number,
  level: number,
  lots: number,
) {
  const valueInQuoteCurrency = Math.abs(entry - level) * lots * 100000;
  // EUR/USD, GBP/USD and AUD/USD have USD as the quote currency.
  // USD/JPY risk is converted approximately from JPY to USD at the entry rate.
  return pair === "USD/JPY"
    ? valueInQuoteCurrency / entry
    : valueInQuoteCurrency;
}

function money(value: number) {
  return `${value < 0 ? "−" : "+"}$${Math.abs(value).toFixed(2)}`;
}
function cx(...classes: Array<string | false | undefined>) {
  return classes.filter(Boolean).join(" ");
}

export default function TradeMindApp() {
  const [page, setPage] = useState<PageId>("overview");
  const [mobileNav, setMobileNav] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [timeframe, setTimeframe] = useState("1H");
  const [pair, setPair] = useState("EUR/USD");
  const [signals, setSignals] = useState(initialSignals);
  const [signalFilter, setSignalFilter] = useState("ALL");
  const [selectedSignal, setSelectedSignal] = useState<Signal | null>(null);
  const [positions, setPositions] = useState(initialPositions);
  const [strategyRules, setStrategyRules] = useState([
    true,
    true,
    true,
    false,
    true,
    true,
  ]);
  const [strategyName, setStrategyName] = useState("London Momentum Pullback");
  const [backtestRun, setBacktestRun] = useState(false);
  const [period, setPeriod] = useState("30D");
  const [search, setSearch] = useState("");
  const [tradeSide, setTradeSide] = useState<"BUY" | "SELL">("BUY");
  const [tradePair, setTradePair] = useState("EUR/USD");
  const [tradeSize, setTradeSize] = useState("0.10");
  const [tradeEntry, setTradeEntry] = useState("1.08426");
  const [tradeStop, setTradeStop] = useState("1.08150");
  const [tradeTarget, setTradeTarget] = useState("1.08840");
  const [notice, setNotice] = useState("");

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
              name={strategyName}
              setName={setStrategyName}
              rules={strategyRules}
              setRules={setStrategyRules}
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
              notify={notify}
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

function MetricCard({
  label,
  value,
  change,
  icon: Icon,
  tone = "blue",
  foot,
}: {
  label: string;
  value: string;
  change?: string;
  icon: ElementType;
  tone?: string;
  foot: string;
}) {
  return (
    <section className="metric-card">
      <div className="metric-top">
        <span>{label}</span>
        <span className={cx("metric-icon", tone)}>
          <Icon size={16} />
        </span>
      </div>
      <div className="metric-value-row">
        <strong>{value}</strong>
        {change && (
          <span
            className={cx(
              "metric-change",
              change.startsWith("-") ? "red" : "green",
            )}
          >
            {change}
          </span>
        )}
      </div>
      <div className="metric-foot">{foot}</div>
    </section>
  );
}

function PanelTitle({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="panel-title">
      <div>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

function Dashboard({
  go,
  timeframe,
  setTimeframe,
  pair,
  setPair,
  signals,
  setSelectedSignal,
  positions,
  period,
  setPeriod,
}: {
  go: (p: PageId) => void;
  timeframe: string;
  setTimeframe: (v: string) => void;
  pair: string;
  setPair: (v: string) => void;
  signals: Signal[];
  setSelectedSignal: (v: Signal) => void;
  positions: Position[];
  period: string;
  setPeriod: (v: string) => void;
}) {
  const market = demoMarketData[pair] ?? demoMarketData["EUR/USD"];
  const marketSignal = signals.find((signal) => signal.pair === pair);
  return (
    <div className="dashboard-stack">
      <div className="metrics-grid">
        <MetricCard
          label="Paper balance"
          value="$10,000.00"
          change="0.0%"
          icon={Wallet}
          foot="Starting simulated balance"
          tone="blue"
        />
        <MetricCard
          label="Today's simulated P&L"
          value="+$124.50"
          change="+1.24%"
          icon={TrendingUp}
          foot="Illustrative daily result"
          tone="green"
        />
        <MetricCard
          label="Open positions"
          value={String(positions.length).padStart(2, "0")}
          change="Paper only"
          icon={Activity}
          foot="No live broker connection"
          tone="purple"
        />
        <MetricCard
          label="Strategy win rate"
          value="64.8%"
          change="54 demo trades"
          icon={Target}
          foot="Illustrative backtest metric"
          tone="cyan"
        />
      </div>
      <div className="dashboard-main-grid">
        <section className="panel chart-panel">
          <div className="chart-panel-head">
            <div className="pair-title">
              <div className="pair-icon">
                {demoPairDetails[pair]?.symbol ?? "¤"}
              </div>
              <div>
                <div className="pair-select-row">
                  <select
                    aria-label="Currency pair"
                    value={pair}
                    onChange={(e) => setPair(e.target.value)}
                  >
                    <option>EUR/USD</option>
                    <option>GBP/USD</option>
                    <option>USD/JPY</option>
                    <option>AUD/USD</option>
                  </select>
                  <span className="market-tag">SPOT FX</span>
                </div>
                <span className="muted small">
                  {demoPairDetails[pair]?.label ?? pair} · illustrative quote
                </span>
              </div>
            </div>
            <div className="quote">
              <strong>{market.current}</strong>
              <span className="muted small">
                <CircleHelp size={13} /> Demo quote
              </span>
            </div>
          </div>
          <div className="chart-toolbar">
            <div className="segmented">
              {["15m", "1H", "4H", "1D"].map((t) => (
                <button
                  key={t}
                  className={timeframe === t ? "selected" : ""}
                  onClick={() => setTimeframe(t)}
                >
                  {t}
                </button>
              ))}
            </div>
            <div className="chart-indicators">
              <span>
                <i className="legend-dot cyan" /> EMA 20
              </span>
              <span>
                <i className="legend-dot blue" /> EMA 50
              </span>
              <span className="optional-indicator">ATR 14</span>
            </div>
            <button className="icon-button" title="Chart options">
              <SlidersHorizontal size={15} />
            </button>
          </div>
          <CandlestickChartView pair={pair} timeframe={timeframe} />
          <div className="chart-legend">
            <span>
              <i className="legend-dot green" /> Bullish candle
            </span>
            <span>
              <i className="legend-dot red" /> Bearish candle
            </span>
            <span>
              <i className="legend-dot cyan" /> AI candidate zone
            </span>
            <span className="chart-note">
              <CircleHelp size={13} /> Demo chart · not live pricing
            </span>
          </div>
        </section>
        <section className="panel intelligence-panel">
          <PanelTitle
            title="AI market intelligence"
            subtitle={`${pair} · Illustrative model interpretation`}
            action={
              <span className="live-indicator">
                <span className="status-dot" /> DEMO
              </span>
            }
          />
          <div className="bias-row">
            <div>
              <span className="label-muted">CURRENT BIAS</span>
              <div className="bias-value">
                {marketSignal?.direction === "SELL" ? (
                  <>
                    <TrendingDown size={18} /> Bearish
                  </>
                ) : marketSignal?.direction === "WAIT" ? (
                  <>
                    <Clock3 size={18} /> Await confirmation
                  </>
                ) : (
                  <>
                    <TrendingUp size={18} /> Bullish
                  </>
                )}
              </div>
            </div>
            <div
              className="probability-ring"
              style={
                {
                  "--progress": `${marketSignal?.probability ?? 0}%`,
                } as CSSProperties
              }
            >
              <div>
                <strong>
                  {marketSignal?.probability ?? "—"}
                  <span>%</span>
                </strong>
                <small>MODEL EST.</small>
              </div>
            </div>
          </div>
          <div className="intelligence-facts">
            <div>
              <span>Market regime</span>
              <strong>{marketSignal?.regime ?? "Unavailable"}</strong>
            </div>
            <div>
              <span>Momentum</span>
              <strong
                className={
                  marketSignal?.direction === "SELL"
                    ? "red"
                    : marketSignal?.direction === "WAIT"
                      ? "amber"
                      : "green"
                }
              >
                {marketSignal?.direction === "SELL"
                  ? "Negative"
                  : marketSignal?.direction === "WAIT"
                    ? "Mixed"
                    : "Positive"}
              </strong>
            </div>
            <div>
              <span>Volatility</span>
              <strong>Not calculated</strong>
            </div>
            <div>
              <span>News risk</span>
              <strong className="amber">Not connected</strong>
            </div>
          </div>
          <div className="ai-explanation">
            <div className="ai-explanation-title">
              <Sparkles size={14} /> MODEL SUMMARY
            </div>
            <p>
              {marketSignal?.note ??
                "No illustrative signal is configured for this pair."}
            </p>
          </div>
          <div className="strategy-alignment">
            <div className="alignment-head">
              <span>Human strategy alignment</span>
              <strong>
                {marketSignal
                  ? `${marketSignal.passed}/${marketSignal.total} passed`
                  : "No signal"}
              </strong>
            </div>
            <div className="alignment-track">
              <span
                style={{
                  width: `${marketSignal && marketSignal.total > 0 ? (marketSignal.passed / marketSignal.total) * 100 : 0}%`,
                }}
              />
            </div>
            <span className="muted tiny">
              Illustrative rule counts only; live rule evaluation is not
              connected.
            </span>
          </div>
          <button
            className="button primary-button full-width"
            onClick={() => go("market-analysis")}
          >
            View full analysis <ChevronRight size={15} />
          </button>
          <p className="micro-disclaimer">
            Experimental model estimate. Not a verified probability of profit.
          </p>
        </section>
      </div>
      <div className="lower-grid">
        <section className="panel signal-panel">
          <PanelTitle
            title="Recent AI signals"
            subtitle="Candidate setups awaiting review"
            action={
              <button className="text-button" onClick={() => go("ai-signals")}>
                View all <ChevronRight size={14} />
              </button>
            }
          />
          <div className="signal-list">
            {signals.slice(0, 3).map((signal) => (
              <SignalRow
                key={signal.pair}
                signal={signal}
                onClick={() => setSelectedSignal(signal)}
              />
            ))}
          </div>
        </section>
        <section className="panel performance-panel">
          <PanelTitle
            title="Strategy performance"
            subtitle="Illustrative equity curve"
            action={
              <div className="segmented compact">
                {["7D", "30D", "90D"].map((v) => (
                  <button
                    className={period === v ? "selected" : ""}
                    onClick={() => setPeriod(v)}
                    key={v}
                  >
                    {v}
                  </button>
                ))}
              </div>
            }
          />
          <div className="performance-summary">
            <strong>+$264.00</strong>
            <span className="positive">
              <TrendingUp size={13} /> +2.64%
            </span>
            <small>Simulated return · {period}</small>
          </div>
          <div className="equity-chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={equityData}>
                <defs>
                  <linearGradient id="equityFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#36d6b0" stopOpacity={0.22} />
                    <stop offset="100%" stopColor="#36d6b0" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  stroke="#233349"
                  strokeDasharray="3 4"
                  vertical={false}
                />
                <XAxis
                  dataKey="day"
                  tick={{ fill: "#8292a8", fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis domain={["dataMin - 30", "dataMax + 30"]} hide />
                <Tooltip
                  contentStyle={{
                    background: "#101d2c",
                    border: "1px solid #2a3b50",
                    borderRadius: 8,
                    color: "#e7effb",
                    fontSize: 12,
                  }}
                  formatter={(v) => [`$${Number(v).toFixed(2)}`, "Balance"]}
                />
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke="#36d6b0"
                  strokeWidth={2}
                  fill="url(#equityFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="performance-stats">
            <div>
              <span>Profit factor</span>
              <strong>1.84</strong>
            </div>
            <div>
              <span>Max drawdown</span>
              <strong className="red">−3.2%</strong>
            </div>
            <div>
              <span>Trades</span>
              <strong>54</strong>
            </div>
          </div>
        </section>
      </div>
      <section className="panel positions-panel">
        <PanelTitle
          title="Open paper positions"
          subtitle="Simulated exposure · no real orders"
          action={
            <button className="text-button" onClick={() => go("paper-trading")}>
              Manage positions <ChevronRight size={14} />
            </button>
          }
        />
        <PositionsTable positions={positions.slice(0, 4)} />
      </section>
    </div>
  );
}


function CandlestickChartView({
  pair,
  timeframe,
}: {
  pair: string;
  timeframe: string;
}) {
  const [data, setData] = useState<MarketDataResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [hoveredCandle, setHoveredCandle] =
    useState<MarketCandle | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function loadMarketData() {
      setLoading(true);
      setError(null);
      setHoveredCandle(null);

      try {
        const params = new URLSearchParams({
          symbol: pair,
          timeframe,
        });

        const response = await fetch(
          `/api/market?${params.toString()}`,
          {
            signal: controller.signal,
            cache: "no-store",
          },
        );

        const result = await response.json();

        if (!response.ok) {
          throw new Error(
            result.error ?? "Unable to load market data.",
          );
        }

        if (
          !Array.isArray(result.candles) ||
          result.candles.length === 0
        ) {
          throw new Error("No candlestick data is available.");
        }

        const candles: MarketCandle[] = result.candles;

        const validCandles = candles.every(
          (candle: MarketCandle) =>
            [
              candle.open,
              candle.high,
              candle.low,
              candle.close,
            ].every(Number.isFinite) &&
            candle.high >= candle.low &&
            candle.high >= candle.open &&
            candle.high >= candle.close &&
            candle.low <= candle.open &&
            candle.low <= candle.close &&
            typeof candle.time === "string",
        );

        if (
          !validCandles ||
          !Number.isFinite(result.current)
        ) {
          throw new Error(
            "The provider returned invalid candle values.",
          );
        }

        setData({
          ...result,
          candles: [...candles].sort(
            (a, b) => a.time.localeCompare(b.time),
          ),
        });
      } catch (err) {
        if (
          err instanceof Error &&
          err.name === "AbortError"
        ) {
          return;
        }

        setError(
          err instanceof Error
            ? err.message
            : "An unexpected market data error occurred.",
        );

        setData(null);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadMarketData();

    return () => controller.abort();
  }, [pair, timeframe, retry]);

  const chart = useMemo(() => {
    if (!data?.candles.length) {
      return null;
    }

    const candles = data.candles;
    const width = 770;
    const height = 280;
    const topPadding = 24;
    const bottomPadding = 18;

    const highest = Math.max(
      ...candles.map((candle) => candle.high),
    );

    const lowest = Math.min(
      ...candles.map((candle) => candle.low),
    );

    const rawRange = highest - lowest;

    const range =
      rawRange || Math.abs(highest) * 0.0001 || 1;

    const min = lowest - range * 0.06;
    const max = highest + range * 0.06;
    const paddedRange = max - min;

    const y = (price: number) =>
      topPadding +
      ((max - price) / paddedRange) *
        (height - topPadding - bottomPadding);

    const slotWidth = width / candles.length;

    return {
      candles,
      width,
      height,
      highest,
      lowest,
      y,
      slotWidth,
      bodyWidth: Math.max(
        2,
        Math.min(9, slotWidth * 0.62),
      ),
      currentY: y(data.current),
    };
  }, [data]);

  const digits = pair.endsWith("JPY") ? 3 : 5;

  const formatPrice = (price: number) =>
    price.toFixed(digits);

  const formatCandleTime = (time: string) => {
    const normalizedTime = time.includes("T")
      ? time
      : `${time.replace(" ", "T")}Z`;

    const parsed = new Date(normalizedTime);

    if (Number.isNaN(parsed.getTime())) {
      return time;
    }

    return parsed.toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
      timeZoneName: "short",
    });
  };

  if (loading && !data) {
    return (
      <div className="candle-chart flex min-h-[310px] items-center justify-center">
        <p className="text-sm text-slate-400">
          <span className="mr-2 inline-block animate-pulse">
            ●
          </span>
          Loading {pair} market candles...
        </p>
      </div>
    );
  }

  if (error || !chart || !data) {
    return (
      <div className="candle-chart flex min-h-[310px] flex-col items-center justify-center gap-3 p-6">
        <AlertTriangle
          size={24}
          className="text-amber-400"
        />

        <p className="text-center text-sm text-slate-300">
          {error ?? "Market data is currently unavailable."}
        </p>

        <button
          type="button"
          className="button secondary-button"
          onClick={() => setRetry((value) => value + 1)}
        >
          <RotateCcw size={14} />
          Retry
        </button>
      </div>
    );
  }

  const activeCandle = hoveredCandle;

  return (
    <div
      className="candle-chart relative"
      onMouseLeave={() => setHoveredCandle(null)}
    >
      <div className="chart-watermark">
        TRADEMIND <span>AI</span>
      </div>

      {/* Chart identification */}
      <div className="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-slate-200">
          {pair}
        </span>

        <span className="text-slate-400">
          {timeframe}
        </span>

        <span className="rounded bg-emerald-500/10 px-2 py-1 text-emerald-400">
          Twelve Data · OHLC
        </span>
      </div>

      {/* Hover information tooltip */}
      {activeCandle && (
        <div className="pointer-events-none absolute left-3 top-12 z-20 rounded-lg border border-slate-700 bg-slate-950/95 p-3 text-xs shadow-xl">
          <div className="mb-2 font-medium text-slate-200">
            {formatCandleTime(activeCandle.time)}
          </div>

          <div className="grid grid-cols-2 gap-x-5 gap-y-1.5">
            <span className="text-slate-400">
              Open
            </span>

            <span className="text-right font-mono text-slate-100">
              {formatPrice(activeCandle.open)}
            </span>

            <span className="text-slate-400">
              High
            </span>

            <span className="text-right font-mono text-emerald-400">
              {formatPrice(activeCandle.high)}
            </span>

            <span className="text-slate-400">
              Low
            </span>

            <span className="text-right font-mono text-rose-400">
              {formatPrice(activeCandle.low)}
            </span>

            <span className="text-slate-400">
              Close
            </span>

            <span
              className={`text-right font-mono ${
                activeCandle.close >= activeCandle.open
                  ? "text-emerald-400"
                  : "text-rose-400"
              }`}
            >
              {formatPrice(activeCandle.close)}
            </span>

            <span className="text-slate-400">
              Direction
            </span>

            <span
              className={`text-right font-semibold ${
                activeCandle.close >= activeCandle.open
                  ? "text-emerald-400"
                  : "text-rose-400"
              }`}
            >
              {activeCandle.close >= activeCandle.open
                ? "BULLISH"
                : "BEARISH"}
            </span>
          </div>
        </div>
      )}

      {/* Interactive candlestick chart */}
      <svg
        viewBox={`0 0 ${chart.width + 50} ${chart.height + 30}`}
        role="img"
        aria-label={`${pair} interactive historical OHLC candlestick chart on ${timeframe}`}
        preserveAspectRatio="none"
        className="block w-full"
      >
        <defs>
          <linearGradient
            id="marketChartBg"
            x1="0"
            y1="0"
            x2="0"
            y2="1"
          >
            <stop
              offset="0%"
              stopColor="#142235"
              stopOpacity=".18"
            />

            <stop
              offset="100%"
              stopColor="#0b1220"
              stopOpacity=".02"
            />
          </linearGradient>
        </defs>

        <rect
          x="0"
          y="0"
          width={chart.width}
          height={chart.height}
          fill="url(#marketChartBg)"
        />

        {/* Price grid and labels */}
        {[0, 1, 2, 3, 4].map((step) => {
          const gridY = 24 + (step / 4) * 238;

          const price =
            chart.highest -
            (step / 4) *
              (chart.highest - chart.lowest);

          return (
            <g key={step}>
              <line
                x1="0"
                x2={chart.width}
                y1={gridY}
                y2={gridY}
                stroke="#1e2d40"
                strokeDasharray="3 5"
              />

              <text
                x={chart.width + 5}
                y={gridY + 4}
                fill="#94a3b8"
                fontSize="10"
              >
                {formatPrice(price)}
              </text>
            </g>
          );
        })}

        {/* Candles with hover targets */}
        {chart.candles.map((candle, index) => {
          const x =
            index * chart.slotWidth +
            chart.slotWidth / 2;

          const openY = chart.y(candle.open);
          const closeY = chart.y(candle.close);
          const highY = chart.y(candle.high);
          const lowY = chart.y(candle.low);

          const bullish = candle.close >= candle.open;

          const color = bullish
            ? "#36d6b0"
            : "#f87171";

          const isActive =
            activeCandle?.time === candle.time;

          return (
            <g
              key={`${candle.time}-${index}`}
              onMouseEnter={() =>
                setHoveredCandle(candle)
              }
              style={{ cursor: "crosshair" }}
            >
              {/* Wide invisible hit area for easier hovering */}
              <rect
                x={index * chart.slotWidth}
                y="0"
                width={chart.slotWidth}
                height={chart.height}
                fill={
                  isActive
                    ? "rgba(148, 163, 184, 0.08)"
                    : "transparent"
                }
              />

              {/* Candle wick */}
              <line
                x1={x}
                x2={x}
                y1={highY}
                y2={lowY}
                stroke={color}
                strokeWidth={isActive ? 2 : 1.2}
                pointerEvents="none"
              />

              {/* Candle body */}
              <rect
                x={x - chart.bodyWidth / 2}
                y={Math.min(openY, closeY)}
                width={chart.bodyWidth}
                height={Math.max(
                  1.5,
                  Math.abs(closeY - openY),
                )}
                rx="0.7"
                fill={color}
                stroke={isActive ? "#ffffff" : color}
                strokeWidth={isActive ? 1 : 0}
                pointerEvents="none"
              />
            </g>
          );
        })}

        {/* Selected candle price line */}
        {activeCandle && (
          <line
            x1="0"
            x2={chart.width}
            y1={chart.y(activeCandle.close)}
            y2={chart.y(activeCandle.close)}
            stroke={
              activeCandle.close >= activeCandle.open
                ? "#36d6b0"
                : "#f87171"
            }
            strokeDasharray="4 4"
            strokeWidth="1.3"
            pointerEvents="none"
          />
        )}

        {/* Current market price line */}
        <line
          x1="0"
          x2={chart.width}
          y1={chart.currentY}
          y2={chart.currentY}
          stroke="#60a5fa"
          strokeDasharray="4 4"
          strokeWidth="1.2"
          pointerEvents="none"
        />

        {/* Current market price label */}
        <rect
          x={chart.width - 72}
          y={chart.currentY - 10}
          width="72"
          height="19"
          rx="3"
          fill="#2563eb"
          pointerEvents="none"
        />

        <text
          x={chart.width - 36}
          y={chart.currentY + 3}
          fill="#ffffff"
          fontSize="10"
          textAnchor="middle"
          pointerEvents="none"
        >
          {formatPrice(data.current)}
        </text>
      </svg>

      {/* Chart footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-3 text-xs text-slate-400">
        <span>
          {activeCandle
            ? "Selected candle close: "
            : "Latest candle close: "}

          <strong className="text-slate-200">
            {formatPrice(
              activeCandle?.close ?? data.current,
            )}
          </strong>
        </span>

        <span>
          {chart.candles[0]?.time} –{" "}
          {chart.candles[chart.candles.length - 1]?.time}
        </span>
      </div>

      {loading && (
        <p className="px-3 pb-2 text-xs text-slate-400">
          Updating chart...
        </p>
      )}
    </div>
  );
}
function SignalRow({
  signal,
  onClick,
}: {
  signal: Signal;
  onClick: () => void;
}) {
  return (
    <button className="signal-row" onClick={onClick}>
      <div className={cx("signal-icon", signal.direction.toLowerCase())}>
        {signal.direction === "BUY" ? (
          <TrendingUp size={16} />
        ) : signal.direction === "SELL" ? (
          <TrendingDown size={16} />
        ) : (
          <Clock3 size={16} />
        )}
      </div>
      <div className="signal-main">
        <div className="signal-name">
          {signal.pair}
          <span
            className={cx("direction-pill", signal.direction.toLowerCase())}
          >
            {signal.direction}
          </span>
        </div>
        <div className="signal-meta">
          {signal.timeframe} timeframe <span>·</span> {signal.passed}/
          {signal.total} rules passed
        </div>
      </div>
      <div className="signal-result">
        <strong>{signal.probability}%</strong>
        <span>model est.</span>
      </div>
      <ChevronRight size={15} className="signal-chevron" />
    </button>
  );
}

function PositionsTable({ positions }: { positions: Position[] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Instrument</th>
            <th>Side</th>
            <th>Entry</th>
            <th>Current</th>
            <th>Stop loss</th>
            <th>Take profit</th>
            <th className="align-right">Sim. P&L</th>
          </tr>
        </thead>
        <tbody>
          {positions.map((p, i) => (
            <tr key={`${p.pair}-${i}`}>
              <td>
                <strong className="table-pair">{p.pair}</strong>
                <small>Forex · Demo</small>
              </td>
              <td>
                <span className={cx("direction-pill", p.side.toLowerCase())}>
                  {p.side.toUpperCase()}
                </span>
              </td>
              <td className="mono">{p.entry}</td>
              <td className="mono">{p.current}</td>
              <td className="mono">{p.stop}</td>
              <td className="mono">{p.target}</td>
              <td
                className={cx("align-right mono", p.pnl >= 0 ? "green" : "red")}
              >
                {money(p.pnl)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MarketAnalysis({
  pair,
  setPair,
  timeframe,
  setTimeframe,
  notify,
}: {
  pair: string;
  setPair: (v: string) => void;
  timeframe: string;
  setTimeframe: (v: string) => void;
  notify: (v: string) => void;
}) {
  return (
    <div className="dashboard-stack">
      <div className="analysis-toolbar panel">
        <div>
          <label className="field-label">INSTRUMENT</label>
          <select
            className="input-control"
            value={pair}
            onChange={(e) => setPair(e.target.value)}
          >
            <option>EUR/USD</option>
            <option>GBP/USD</option>
            <option>USD/JPY</option>
            <option>AUD/USD</option>
          </select>
        </div>
        <div>
          <label className="field-label">TIMEFRAME</label>
          <div className="segmented">
            {["15m", "1H", "4H", "1D"].map((t) => (
              <button
                key={t}
                className={timeframe === t ? "selected" : ""}
                onClick={() => setTimeframe(t)}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        <button
          className="button secondary-button"
          onClick={() =>
            notify("Technical overlays updated for the demo chart.")
          }
        >
          <SlidersHorizontal size={14} /> Indicators
        </button>
      </div>
      <div className="panel analysis-chart">
        <PanelTitle
          title={`${pair} technical analysis`}
          subtitle={`Illustrative price action · ${timeframe} timeframe`}
        />
        <CandlestickChartView pair={pair} timeframe={timeframe} />
      </div>
      <div className="three-col-grid">
        <div className="panel analysis-card">
          <PanelTitle
            title="Trend structure"
            subtitle="Illustrative classification · not computed from history"
          />
          <div className="analysis-stat">
            <span>Higher timeframe</span>
            <strong className="green">Bullish</strong>
          </div>
          <div className="analysis-stat">
            <span>Short-term trend</span>
            <strong className="green">Bullish</strong>
          </div>
          <div className="analysis-stat">
            <span>Market structure</span>
            <strong>Higher highs</strong>
          </div>
        </div>
        <div className="panel analysis-card">
          <PanelTitle
            title="Momentum & volatility"
            subtitle="Sample indicators · not calculated from historical candles"
          />
          <div className="analysis-stat">
            <span>RSI (14)</span>
            <strong>61.4</strong>
          </div>
          <div className="analysis-stat">
            <span>ADX (14)</span>
            <strong>27.8</strong>
          </div>
          <div className="analysis-stat">
            <span>ATR (14)</span>
            <strong>0.00124</strong>
          </div>
        </div>
        <div className="panel analysis-card">
          <PanelTitle title="Key price levels" />
          <div className="analysis-stat">
            <span>Resistance</span>
            <strong className="red">
              {(demoMarketData[pair] ?? demoMarketData["EUR/USD"]).resistance}
            </strong>
          </div>
          <div className="analysis-stat">
            <span>Current price</span>
            <strong>
              {(demoMarketData[pair] ?? demoMarketData["EUR/USD"]).current}
            </strong>
          </div>
          <div className="analysis-stat">
            <span>Support</span>
            <strong className="green">
              {(demoMarketData[pair] ?? demoMarketData["EUR/USD"]).support}
            </strong>
          </div>
        </div>
      </div>
      <div className="panel">
        <PanelTitle
          title="Analysis breakdown"
          subtitle="Observations are illustrative and require live-data validation"
        />
        <div className="breakdown-list">
          {[
            [
              "Technical indicators",
              "EMA 20 is above EMA 50; momentum remains positive.",
            ],
            ["Price action", "Price is holding above the recent support zone."],
            [
              "Cross-timeframe alignment",
              "Higher timeframes currently agree with the bullish bias.",
            ],
            [
              "Market regime",
              "The example model classifies conditions as trending.",
            ],
            [
              "Event risk",
              "Check a trusted economic calendar before any real decision.",
            ],
            [
              "Human strategy",
              "4 of 5 configured conditions pass; confirmation remains outstanding.",
            ],
          ].map(([a, b], i) => (
            <div className="breakdown-item" key={a}>
              <span className="breakdown-number">0{i + 1}</span>
              <div>
                <strong>{a}</strong>
                <p>{b}</p>
              </div>
              <span className={cx("status-chip", i === 5 ? "amber" : "green")}>
                {i === 5 ? "Pending" : "Demo observation"}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function SignalsPage({
  signals,
  filter,
  setFilter,
  search,
  setSearch,
  onSelect,
}: {
  signals: Signal[];
  filter: string;
  setFilter: (v: string) => void;
  search: string;
  setSearch: (v: string) => void;
  onSelect: (v: Signal) => void;
}) {
  return (
    <div className="dashboard-stack">
      <div className="metrics-grid compact-metrics">
        <MetricCard
          label="Candidates today"
          value="08"
          icon={Activity}
          foot="Illustrative signal feed"
          tone="blue"
        />
        <MetricCard
          label="Awaiting confirmation"
          value="03"
          icon={Clock3}
          foot="Not yet eligible"
          tone="amber"
        />
        <MetricCard
          label="Strategy-qualified"
          value="02"
          icon={ShieldCheck}
          foot="Demo rule evaluation"
          tone="green"
        />
        <MetricCard
          label="Rejected setups"
          value="04"
          icon={TrendingDown}
          foot="Filtered by rules"
          tone="purple"
        />
      </div>
      <section className="panel">
        <PanelTitle
          title="Signal candidates"
          subtitle="Review evidence before accepting any simulated setup"
        />
        <div className="filters-row">
          <div className="search-field">
            <Search size={15} />
            <input
              id="global-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search pair or market regime"
            />
          </div>
          <div className="filter-pills">
            {["ALL", "BUY", "SELL", "WAIT"].map((v) => (
              <button
                key={v}
                className={filter === v ? "selected" : ""}
                onClick={() => setFilter(v)}
              >
                {v}
              </button>
            ))}
          </div>
          <button
            className="button secondary-button"
            onClick={() => {
              setSearch("");
              setFilter("ALL");
            }}
          >
            <Filter size={14} /> Reset
          </button>
        </div>
        <div className="signal-cards">
          {signals.map((s) => (
            <button
              key={s.pair}
              className="signal-card"
              onClick={() => onSelect(s)}
            >
              <div className="signal-card-top">
                <span
                  className={cx("direction-pill", s.direction.toLowerCase())}
                >
                  {s.direction} CANDIDATE
                </span>
                <span className="muted tiny">{s.time}</span>
              </div>
              <div className="signal-card-pair">
                {s.pair}
                <span>{s.timeframe}</span>
              </div>
              <div className="signal-prob-row">
                <div>
                  <strong>{s.probability}%</strong>
                  <small>Model estimate</small>
                </div>
                <div className="mini-progress">
                  <span style={{ width: `${s.probability}%` }} />
                </div>
              </div>
              <div className="signal-card-facts">
                <span>{s.regime}</span>
                <span>
                  {s.passed}/{s.total} rules passed
                </span>
                <span>R:R {s.rr}</span>
              </div>
              <div className="signal-card-footer">
                Review signal <ChevronRight size={14} />
              </div>
            </button>
          ))}
        </div>
        {signals.length === 0 && (
          <div className="empty-state">
            <Search size={24} />
            <strong>No matching signals</strong>
            <span>Change the filters or clear your search.</span>
          </div>
        )}
      </section>
      <p className="micro-disclaimer">
        Model estimates are experimental demo values, not verified probabilities
        of a profitable trade. Signal quality can change and losses are
        possible.
      </p>
    </div>
  );
}

function StrategyBuilder({
  name,
  setName,
  rules,
  setRules,
  go,
  notify,
}: {
  name: string;
  setName: (v: string) => void;
  rules: boolean[];
  setRules: (v: boolean[] | ((current: boolean[]) => boolean[])) => void;
  go: (p: PageId) => void;
  notify: (v: string) => void;
}) {
  const ruleGroups: Array<{
    title: string;
    description: string;
    items: Array<[string, string]>;
  }> = [
    {
      title: "Trend conditions",
      description: "Align the setup with broader market direction",
      items: [
        [
          "Higher timeframe trend agrees",
          "4H structure agrees with trade direction",
        ],
        ["Short timeframe confirms", "1H momentum supports the setup"],
      ],
    },
    {
      title: "Price action",
      description: "Wait for price to reach a meaningful area",
      items: [
        [
          "Price enters key zone",
          "Price is near a pre-defined support/resistance area",
        ],
        [
          "Liquidity confirmation",
          "Sweep or breakout confirmation is detected",
        ],
      ],
    },
    {
      title: "AI & risk filters",
      description: "Use the model as a filter, not as an oracle",
      items: [
        ["Model estimate threshold", "Experimental directional estimate ≥ 70%"],
        ["Risk/reward minimum", "Potential reward is at least 2× initial risk"],
      ],
    },
  ];
  let n = 0;
  const passed = rules.filter(Boolean).length;
  return (
    <div className="dashboard-stack">
      <div className="strategy-layout">
        <div className="dashboard-stack">
          <section className="panel">
            <PanelTitle
              title="Strategy configuration"
              subtitle="Rules are evaluated against illustrative data"
            />
            <label className="field-label">STRATEGY NAME</label>
            <input
              className="input-control full-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <div className="two-field-grid">
              <div>
                <label className="field-label">PRIMARY PAIR</label>
                <select className="input-control">
                  <option>EUR/USD</option>
                  <option>GBP/USD</option>
                  <option>Multi-pair</option>
                </select>
              </div>
              <div>
                <label className="field-label">PRIMARY TIMEFRAME</label>
                <select className="input-control">
                  <option>1H</option>
                  <option>15m</option>
                  <option>4H</option>
                  <option>1D</option>
                </select>
              </div>
            </div>
          </section>
          {ruleGroups.map((group) => (
            <section className="panel" key={group.title}>
              <PanelTitle title={group.title} subtitle={group.description} />
              <div className="rule-list">
                {group.items.map(([title, desc]) => {
                  const idx = n++;
                  return (
                    <div className="rule-row" key={title}>
                      <div className="rule-copy">
                        <strong>{title}</strong>
                        <span>{desc}</span>
                      </div>
                      <button
                        aria-label={`${rules[idx] ? "Disable" : "Enable"} rule: ${title}`}
                        className={cx("toggle", rules[idx] && "on")}
                        onClick={() =>
                          setRules((r: boolean[]) =>
                            r.map((v, i) => (i === idx ? !v : v)),
                          )
                        }
                      >
                        <span />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
        <aside className="dashboard-stack">
          <section className="panel strategy-summary">
            <div className="summary-icon">
              <BrainCircuit size={19} />
            </div>
            <h2>Strategy readiness</h2>
            <p>
              Evaluate rule alignment before allowing a setup into paper
              trading.
            </p>
            <div
              className="readiness-ring"
              style={
                {
                  "--progress": `${Math.round((passed / 6) * 100)}%`,
                } as CSSProperties
              }
            >
              <div>
                <strong>{passed}/6</strong>
                <small>RULES ENABLED</small>
              </div>
            </div>
            <div className="alignment-track">
              <span style={{ width: `${(passed / 6) * 100}%` }} />
            </div>
            <div className="summary-line">
              <span>Enabled rules</span>
              <strong>{passed} of 6</strong>
            </div>
            <div className="summary-line">
              <span>Risk per trade</span>
              <strong>1.0%</strong>
            </div>
            <div className="summary-line">
              <span>Maximum daily loss</span>
              <strong>3.0%</strong>
            </div>
            <div className="summary-line">
              <span>Live execution</span>
              <strong className="red">Disabled</strong>
            </div>
            <button
              className="button primary-button full-width"
              onClick={() => {
                notify("Strategy saved locally for this session.");
              }}
            >
              {" "}
              <Save size={14} /> Save strategy
            </button>
            <button
              className="button secondary-button full-width"
              onClick={() => go("backtesting")}
            >
              <FlaskConical size={14} /> Backtest strategy
            </button>
          </section>
          <div className="notice-box">
            <ShieldCheck size={17} />
            <p>
              Risk limits help structure decisions but cannot prevent gaps,
              slippage, or losses. Validate rules on unseen data.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}

function Backtesting({
  run,
  setRun,
  period,
  setPeriod,
  notify,
}: {
  run: boolean;
  setRun: (v: boolean) => void;
  period: string;
  setPeriod: (v: string) => void;
  notify: (v: string) => void;
}) {
  return (
    <div className="dashboard-stack">
      <section className="panel">
        <PanelTitle
          title="Backtest configuration"
          subtitle="Configure assumptions before evaluating a strategy"
        />
        <div className="backtest-fields">
          <div>
            <label className="field-label">STRATEGY</label>
            <select className="input-control">
              <option>London Momentum Pullback</option>
              <option>Trend Continuation</option>
              <option>Range Reversion</option>
            </select>
          </div>
          <div>
            <label className="field-label">INSTRUMENT</label>
            <select className="input-control">
              <option>EUR/USD</option>
              <option>GBP/USD</option>
              <option>USD/JPY</option>
              <option>Multi-pair</option>
            </select>
          </div>
          <div>
            <label className="field-label">PERIOD</label>
            <select
              className="input-control"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
            >
              <option>7D</option>
              <option>30D</option>
              <option>90D</option>
            </select>
          </div>
          <div>
            <label className="field-label">INITIAL BALANCE</label>
            <input className="input-control" defaultValue="10000" />
          </div>
          <div>
            <label className="field-label">SPREAD ASSUMPTION</label>
            <input className="input-control" defaultValue="0.4 pips" />
          </div>
          <div>
            <label className="field-label">SLIPPAGE</label>
            <input className="input-control" defaultValue="0.2 pips" />
          </div>
        </div>
        <div className="backtest-actions">
          <span className="muted tiny">
            <AlertTriangle size={13} /> Results below are sample fixtures, not a
            completed historical simulation.
          </span>
          <button
            className="button primary-button"
            onClick={() => {
              setRun(true);
              notify(
                "Demo backtest completed. Results remain illustrative, not calculated from historical candles.",
              );
            }}
          >
            <Play size={14} /> Run demo backtest
          </button>
        </div>
      </section>
      {run && (
        <div className="notice-box">
          <CheckCircle2 size={17} />
          <p>
            Demo run complete. This UI currently displays sample metrics; a real
            backtesting engine and verified historical dataset have not been
            connected.
          </p>
        </div>
      )}
      <div className="metrics-grid">
        <MetricCard
          label="Total return"
          value={run ? "+2.64%" : "+2.64%"}
          change="Sample result"
          icon={TrendingUp}
          foot="Illustrative only"
          tone="green"
        />
        <MetricCard
          label="Win rate"
          value="64.8%"
          icon={Target}
          foot="54 sample trades"
          tone="blue"
        />
        <MetricCard
          label="Profit factor"
          value="1.84"
          icon={Gauge}
          foot="Sample gross profit / loss"
          tone="purple"
        />
        <MetricCard
          label="Max drawdown"
          value="−3.2%"
          icon={TrendingDown}
          foot="Sample peak-to-trough"
          tone="red"
        />
      </div>
      <section className="panel">
        <PanelTitle
          title="Equity curve"
          subtitle={`Sample balance series · ${period}`}
          action={<span className="status-chip amber">Illustrative data</span>}
        />
        <div className="backtest-chart">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={equityData}>
              <defs>
                <linearGradient id="btFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#4e91ff" stopOpacity={0.22} />
                  <stop offset="100%" stopColor="#4e91ff" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid
                stroke="#233349"
                strokeDasharray="3 4"
                vertical={false}
              />
              <XAxis
                dataKey="day"
                tick={{ fill: "#8292a8", fontSize: 11 }}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                tick={{ fill: "#8292a8", fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                domain={["dataMin - 50", "dataMax + 50"]}
              />
              <Tooltip
                contentStyle={{
                  background: "#101d2c",
                  border: "1px solid #2a3b50",
                  borderRadius: 8,
                  color: "#e7effb",
                  fontSize: 12,
                }}
              />
              <Area
                dataKey="value"
                type="monotone"
                stroke="#4e91ff"
                fill="url(#btFill)"
                strokeWidth={2}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
}

function PaperTrading({
  positions,
  side,
  setSide,
  pair,
  setPair,
  size,
  setSize,
  entry,
  setEntry,
  stop,
  setStop,
  target,
  setTarget,
  onPlace,
  notify,
}: {
  positions: Position[];
  side: "BUY" | "SELL";
  setSide: (v: "BUY" | "SELL") => void;
  pair: string;
  setPair: (v: string) => void;
  size: string;
  setSize: (v: string) => void;
  entry: string;
  setEntry: (v: string) => void;
  stop: string;
  setStop: (v: string) => void;
  target: string;
  setTarget: (v: string) => void;
  onPlace: () => void;
  notify: (v: string) => void;
}) {
  function updateOrderDefaults(nextPair: string, nextSide: "BUY" | "SELL") {
    const defaults = getDemoOrderDefaults(nextPair, nextSide);
    setEntry(defaults.entry);
    setStop(defaults.stop);
    setTarget(defaults.target);
  }

  function handlePairChange(nextPair: string) {
    setPair(nextPair);
    updateOrderDefaults(nextPair, side);
  }

  function handleSideChange(nextSide: "BUY" | "SELL") {
    setSide(nextSide);
    updateOrderDefaults(pair, nextSide);
  }

  const entryValue = Number(entry);
  const stopValue = Number(stop);
  const targetValue = Number(target);
  const sizeValue = Number(size);
  const estimatesValid =
    [entryValue, stopValue, targetValue, sizeValue].every(Number.isFinite) &&
    entryValue > 0 &&
    stopValue > 0 &&
    targetValue > 0 &&
    sizeValue > 0;
  const risk = estimatesValid
    ? estimateFxRiskUsd(pair, entryValue, stopValue, sizeValue)
    : null;
  const reward = estimatesValid
    ? estimateFxRiskUsd(pair, entryValue, targetValue, sizeValue)
    : null;
  return (
    <div className="dashboard-stack">
      <div className="metrics-grid">
        <MetricCard
          label="Paper balance"
          value="$10,000.00"
          icon={Wallet}
          foot="Simulated starting equity"
          tone="blue"
        />
        <MetricCard
          label="Open positions"
          value={String(positions.length).padStart(2, "0")}
          icon={Activity}
          foot="No live exposure"
          tone="purple"
        />
        <MetricCard
          label="Open P&L"
          value={money(positions.reduce((a, p) => a + p.pnl, 0))}
          icon={TrendingUp}
          foot="Illustrative only"
          tone="green"
        />
        <MetricCard
          label="Execution mode"
          value="PAPER"
          icon={ShieldCheck}
          foot="Broker execution disabled"
          tone="cyan"
        />
      </div>
      <div className="paper-layout">
        <section className="panel">
          <PanelTitle
            title="Simulated order ticket"
            subtitle="Validate levels before placing a demo order"
          />
          <div className="side-selector">
            <button
              className={side === "BUY" ? "buy-selected" : ""}
              onClick={() => handleSideChange("BUY")}
            >
              <TrendingUp size={16} /> Buy / Long
            </button>
            <button
              className={side === "SELL" ? "sell-selected" : ""}
              onClick={() => handleSideChange("SELL")}
            >
              <TrendingDown size={16} /> Sell / Short
            </button>
          </div>
          <label className="field-label">CURRENCY PAIR</label>
          <select
            className="input-control full-input"
            value={pair}
            onChange={(e) => handlePairChange(e.target.value)}
          >
            <option>EUR/USD</option>
            <option>GBP/USD</option>
            <option>USD/JPY</option>
            <option>AUD/USD</option>
          </select>
          <div className="two-field-grid">
            <div>
              <label className="field-label">POSITION SIZE (LOTS)</label>
              <input
                className="input-control"
                type="number"
                min="0.01"
                step="0.01"
                value={size}
                onChange={(e) => setSize(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label">ENTRY PRICE</label>
              <input
                className="input-control"
                type="number"
                step={pair.endsWith("JPY") ? "0.001" : "0.00001"}
                value={entry}
                onChange={(e) => setEntry(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label">STOP LOSS</label>
              <input
                className="input-control"
                type="number"
                step={pair.endsWith("JPY") ? "0.001" : "0.00001"}
                value={stop}
                onChange={(e) => setStop(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label">TAKE PROFIT</label>
              <input
                className="input-control"
                type="number"
                step={pair.endsWith("JPY") ? "0.001" : "0.00001"}
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              />
            </div>
          </div>
          <div className="order-estimates">
            <div>
              <span>Estimated risk*</span>
              <strong className="red">
                {risk === null ? "—" : `${risk.toFixed(2)}`}
              </strong>
            </div>
            <div>
              <span>Potential reward*</span>
              <strong className="green">
                {reward === null ? "—" : `${reward.toFixed(2)}`}
              </strong>
            </div>
            <div>
              <span>Reward / risk</span>
              <strong>
                {risk !== null && reward !== null && risk > 0
                  ? (reward / risk).toFixed(2)
                  : "—"}{" "}
                : 1
              </strong>
            </div>
          </div>
          <p className="micro-disclaimer">
            *Approximate demo estimates. USD/JPY converts JPY exposure at the
            entry rate; spreads, swaps, margin and slippage are excluded.
          </p>
          <button
            className="button primary-button full-width"
            onClick={onPlace}
          >
            <Check size={15} /> Place paper trade
          </button>
          <p className="micro-disclaimer centered">
            This action only adds a local simulated position. It never contacts
            a broker.
          </p>
        </section>
        <section className="panel">
          <PanelTitle
            title="Open positions"
            subtitle={`${positions.length} simulated position${positions.length === 1 ? "" : "s"}`}
          />
          {positions.length ? (
            <PositionsTable positions={positions} />
          ) : (
            <div className="empty-state">
              <Wallet size={24} />
              <strong>No open positions</strong>
              <span>Place a paper trade to populate this list.</span>
            </div>
          )}
          <div className="notice-box compact-notice">
            <ShieldCheck size={17} />
            <p>
              Paper trading is for interface testing only. Demo positions do not
              model real spreads, swaps, margin calls, or slippage.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}

function TradeHistory({ positions }: { positions: Position[] }) {
  const [filter, setFilter] = useState<"ALL" | "OPEN" | "CLOSED">("ALL");
  const visiblePositions = filter === "CLOSED" ? [] : positions;
  return (
    <div className="dashboard-stack">
      <div className="metrics-grid">
        <MetricCard
          label="Trades logged"
          value={String(positions.length).padStart(2, "0")}
          icon={History}
          foot="Current demo session"
          tone="blue"
        />
        <MetricCard
          label="Open positions"
          value={String(positions.length).padStart(2, "0")}
          icon={Activity}
          foot="Not yet closed"
          tone="purple"
        />
        <MetricCard
          label="Closed trades"
          value="00"
          icon={CheckCircle2}
          foot="No closed demo trades yet"
          tone="green"
        />
        <MetricCard
          label="Session P&L"
          value={money(positions.reduce((a, p) => a + p.pnl, 0))}
          icon={CircleDollarSign}
          foot="Illustrative unrealized value"
          tone="cyan"
        />
      </div>
      <section className="panel">
        <PanelTitle
          title="Trade journal"
          subtitle="Local simulated positions for this session"
          action={
            <div className="filter-pills" aria-label="Trade history filter">
              {(["ALL", "OPEN", "CLOSED"] as const).map((value) => (
                <button
                  key={value}
                  className={filter === value ? "selected" : ""}
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                >
                  {value === "ALL"
                    ? "All"
                    : value === "OPEN"
                      ? "Open"
                      : "Closed"}
                </button>
              ))}
            </div>
          }
        />
        {visiblePositions.length ? (
          <PositionsTable positions={visiblePositions} />
        ) : (
          <div className="empty-state">
            {filter === "CLOSED" ? (
              <CheckCircle2 size={24} />
            ) : (
              <BookOpen size={24} />
            )}
            <strong>
              {filter === "CLOSED"
                ? "No closed trades yet"
                : "No trade records yet"}
            </strong>
            <span>
              {filter === "CLOSED"
                ? "This demo does not have a close-trade action yet, so no completed trades are recorded."
                : "Your simulated open positions will appear here."}
            </span>
          </div>
        )}
        <div className="notice-box compact-notice">
          <AlertTriangle size={16} />
          <p>
            This journal is session-only. Trades are not persisted and do not
            represent verified historical performance.
          </p>
        </div>
      </section>
    </div>
  );
}

function SettingsPage({ notify }: { notify: (v: string) => void }) {
  const [compact, setCompact] = useState(false),
    [alerts, setAlerts] = useState(true),
    [confirm, setConfirm] = useState(true);
  return (
    <div className="settings-layout">
      <section className="panel">
        <PanelTitle
          title="Workspace preferences"
          subtitle="Customize the local demo experience"
        />
        {[
          [
            "Compact data density",
            "Reduce spacing in tables and panels",
            compact,
            setCompact,
          ],
          [
            "Signal notifications",
            "Show in-app alerts for demo signals",
            alerts,
            setAlerts,
          ],
          [
            "Confirm paper orders",
            "Review order levels before simulated placement",
            confirm,
            setConfirm,
          ],
        ].map(([title, desc, value, handler]) => (
          <div className="rule-row" key={String(title)}>
            <div className="rule-copy">
              <strong>{String(title)}</strong>
              <span>{String(desc)}</span>
            </div>
            <button
              className={cx("toggle", value && "on")}
              onClick={() => {
                (handler as (v: boolean) => void)(!value);
                notify(`${String(title)} preference updated for this session.`);
              }}
            >
              <span />
            </button>
          </div>
        ))}
      </section>
      <section className="panel">
        <PanelTitle title="Data & safety" />
        <div className="settings-info">
          <span>Market data</span>
          <strong>Illustrative fixtures only</strong>
        </div>
        <div className="settings-info">
          <span>AI inference</span>
          <strong>Not connected</strong>
        </div>
        <div className="settings-info">
          <span>Broker execution</span>
          <strong className="red">Disabled</strong>
        </div>
        <div className="settings-info">
          <span>Persistence</span>
          <strong>In-memory session state</strong>
        </div>
        <button
          className="button secondary-button full-width"
          onClick={() =>
            notify(
              "No live data or broker credentials are stored by this prototype.",
            )
          }
        >
          <ShieldCheck size={15} /> Review safety status
        </button>
      </section>
    </div>
  );
}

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