"use client";

import { useMemo, useState } from "react";
import type { CSSProperties, ElementType, ReactNode } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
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
    setSelectedSignal(null);
    setTradePair(signal.pair);
    setTradeSide(signal.direction);
    setTradeEntry(
      signal.pair === "EUR/USD"
        ? "1.08426"
        : signal.pair === "GBP/USD"
          ? "1.27120"
          : "149.820",
    );
    go("paper-trading");
    notify(`${signal.pair} candidate loaded into the paper order ticket.`);
  }
  function placePaperTrade() {
    const entry = Number(tradeEntry),
      stop = Number(tradeStop),
      target = Number(tradeTarget),
      size = Number(tradeSize);
    if (
      ![entry, stop, target, size].every(Number.isFinite) ||
      entry <= 0 ||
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
        "Check the order levels: stop loss and take profit are on the wrong side of entry.",
      );
      return;
    }
    setPositions((p) => [
      {
        pair: tradePair,
        side: tradeSide === "BUY" ? "Long" : "Short",
        entry: entry.toFixed(5),
        current: entry.toFixed(5),
        stop: stop.toFixed(5),
        target: target.toFixed(5),
        pnl: 0,
      },
      ...p,
    ]);
    notify(
      `Simulated ${tradeSide} order created for ${tradePair}. No real order was sent.`,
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
              <div className="pair-icon">€</div>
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
                  Euro / US Dollar · illustrative quote
                </span>
              </div>
            </div>
            <div className="quote">
              <strong>
                {pair === "EUR/USD"
                  ? "1.08426"
                  : pair === "GBP/USD"
                    ? "1.27120"
                    : pair === "USD/JPY"
                      ? "149.820"
                      : "0.66142"}
              </strong>
              <span className="positive">
                <ArrowUpRight size={14} /> +0.29%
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
            subtitle="EUR/USD · Model interpretation"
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
                <TrendingUp size={18} /> Bullish
              </div>
            </div>
            <div
              className="probability-ring"
              style={{ "--progress": "72%" } as CSSProperties}
            >
              <div>
                <strong>
                  72<span>%</span>
                </strong>
                <small>MODEL EST.</small>
              </div>
            </div>
          </div>
          <div className="intelligence-facts">
            <div>
              <span>Market regime</span>
              <strong>Trending</strong>
            </div>
            <div>
              <span>Momentum</span>
              <strong className="green">Positive</strong>
            </div>
            <div>
              <span>Volatility</span>
              <strong>Moderate</strong>
            </div>
            <div>
              <span>News risk</span>
              <strong className="amber">Moderate</strong>
            </div>
          </div>
          <div className="ai-explanation">
            <div className="ai-explanation-title">
              <Sparkles size={14} /> MODEL SUMMARY
            </div>
            <p>
              Higher-timeframe structure is bullish with positive momentum.
              Price is approaching a resistance area; wait for confirmation
              before considering a long setup.
            </p>
          </div>
          <div className="strategy-alignment">
            <div className="alignment-head">
              <span>Human strategy alignment</span>
              <strong>4/5 passed</strong>
            </div>
            <div className="alignment-track">
              <span style={{ width: "80%" }} />
            </div>
            <span className="muted tiny">
              One confirmation condition remains unresolved.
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
  const market = demoMarketData[pair] ?? demoMarketData["EUR/USD"];
  return (
    <div className="candle-chart">
      <div className="chart-watermark">
        TRADEMIND <span>AI</span>
      </div>
      <svg
        viewBox="0 0 820 310"
        role="img"
        aria-label={`Illustrative ${pair} candlestick chart on ${timeframe} timeframe`}
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id="resistance" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#f87171" stopOpacity=".12" />
            <stop offset="1" stopColor="#f87171" stopOpacity=".02" />
          </linearGradient>
          <linearGradient id="support" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#36d6b0" stopOpacity=".02" />
            <stop offset="1" stopColor="#36d6b0" stopOpacity=".12" />
          </linearGradient>
        </defs>
        {[38, 86, 134, 182, 230, 278].map((y) => (
          <line
            key={y}
            x1="0"
            x2="770"
            y1={y}
            y2={y}
            stroke="#1e2d40"
            strokeDasharray="3 5"
          />
        ))}
        {[100, 200, 300, 400, 500, 600, 700].map((x) => (
          <line
            key={x}
            x1={x}
            x2={x}
            y1="0"
            y2="280"
            stroke="#1e2d40"
            strokeDasharray="3 5"
          />
        ))}
        <rect x="0" y="40" width="770" height="27" fill="url(#resistance)" />
        <rect x="0" y="225" width="770" height="25" fill="url(#support)" />
        <text x="635" y="33" fill="#fca5a5" fontSize="10">
          RESISTANCE {market.resistance}
        </text>
        <text x="650" y="267" fill="#36d6b0" fontSize="10">
          SUPPORT {market.support}
        </text>
        <path
          d="M20 244 C110 232 150 208 225 196 S350 165 425 147 S560 120 760 94"
          fill="none"
          stroke="#4e91ff"
          strokeWidth="1.6"
          opacity=".8"
        />
        <path
          d="M20 256 C100 235 150 224 225 202 S355 173 425 157 S560 135 760 111"
          fill="none"
          stroke="#4bd5f2"
          strokeWidth="1.8"
        />
        {candles.map(([x, high, low, open, close], i) => {
          const up = close < open;
          const color = up ? "#36d6b0" : "#f87171";
          return (
            <g key={x}>
              <line
                x1={x}
                x2={x}
                y1={high}
                y2={low}
                stroke={color}
                strokeWidth="1.3"
              />
              <rect
                x={x - 5}
                y={Math.min(open, close)}
                width="10"
                height={Math.max(4, Math.abs(close - open))}
                rx="1"
                fill={color}
                opacity=".92"
              />
            </g>
          );
        })}
        <line
          x1="0"
          x2="770"
          y1="120"
          y2="120"
          stroke="#36d6b0"
          strokeDasharray="4 4"
          strokeWidth="1"
        />
        <rect x="771" y="111" width="49" height="18" rx="2" fill="#36d6b0" />
        <text x="774" y="123" fontSize="9" fill="#04131c" fontWeight="700">
          {market.current}
        </text>
        <line
          x1="350"
          x2="770"
          y1="70"
          y2="70"
          stroke="#36d6b0"
          strokeDasharray="4 4"
          strokeWidth="1.2"
        />
        <line
          x1="350"
          x2="770"
          y1="202"
          y2="202"
          stroke="#f87171"
          strokeDasharray="4 4"
          strokeWidth="1.2"
        />
        <rect
          x="355"
          y="75"
          width="144"
          height="20"
          rx="3"
          fill="#132b36"
          stroke="#245e5c"
        />
        <text x="363" y="88" fill="#6ee7c4" fontSize="9">
          AI SETUP ZONE · DEMO
        </text>
        {[
          ["09:00", 20],
          ["11:00", 180],
          ["13:00", 340],
          ["15:00", 500],
          ["17:00", 660],
        ].map(([label, x]) => (
          <text key={label} x={Number(x)} y="300" fill="#6f8199" fontSize="10">
            {label}
          </text>
        ))}
      </svg>
      <div className="chart-overlay-note">
        <span className="status-dot" /> ILLUSTRATIVE PRICE SERIES
      </div>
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
          <PanelTitle title="Trend structure" />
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
          <PanelTitle title="Momentum & volatility" />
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
  const risk =
    Math.abs(Number(entry) - Number(stop)) * Number(size || 0) * 100000;
  const reward =
    Math.abs(Number(target) - Number(entry)) * Number(size || 0) * 100000;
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
              onClick={() => setSide("BUY")}
            >
              <TrendingUp size={16} /> Buy / Long
            </button>
            <button
              className={side === "SELL" ? "sell-selected" : ""}
              onClick={() => setSide("SELL")}
            >
              <TrendingDown size={16} /> Sell / Short
            </button>
          </div>
          <label className="field-label">CURRENCY PAIR</label>
          <select
            className="input-control full-input"
            value={pair}
            onChange={(e) => setPair(e.target.value)}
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
                step="0.00001"
                value={entry}
                onChange={(e) => setEntry(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label">STOP LOSS</label>
              <input
                className="input-control"
                type="number"
                step="0.00001"
                value={stop}
                onChange={(e) => setStop(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label">TAKE PROFIT</label>
              <input
                className="input-control"
                type="number"
                step="0.00001"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              />
            </div>
          </div>
          <div className="order-estimates">
            <div>
              <span>Estimated risk*</span>
              <strong className="red">${risk.toFixed(2)}</strong>
            </div>
            <div>
              <span>Potential reward*</span>
              <strong className="green">${reward.toFixed(2)}</strong>
            </div>
            <div>
              <span>Reward / risk</span>
              <strong>{risk > 0 ? (reward / risk).toFixed(2) : "—"} : 1</strong>
            </div>
          </div>
          <p className="micro-disclaimer">
            *Simplified estimates for major FX pairs; not margin or pip-value
            accurate across all instruments.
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
  const [filter, setFilter] = useState("ALL");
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
            <button
              className="button secondary-button"
              onClick={() => setFilter(filter === "ALL" ? "OPEN" : "ALL")}
            >
              <ListFilter size={14} />
              {filter === "ALL" ? "All records" : "Open only"}
            </button>
          }
        />
        {positions.length ? (
          <PositionsTable
            positions={filter === "OPEN" ? positions : positions}
          />
        ) : (
          <div className="empty-state">
            <BookOpen size={24} />
            <strong>No trade records yet</strong>
            <span>Your simulated trade activity will appear here.</span>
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
