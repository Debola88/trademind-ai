// Every page of the signed-in app: its address, sidebar entry, title and
// one-line description. Adding a page means adding it here (and to PageId).

import {
  BrainCircuit, CandlestickChart, ClipboardCheck, CreditCard, FileChartColumn, FlaskConical, History,
  Gauge, Landmark, LayoutDashboard, Layers, MessagesSquare, PieChart, Settings, SlidersHorizontal, Wallet,
} from "lucide-react";
import type { PageId } from "@trademind/shared/trademind-types";

export const pageRouteMap: Record<PageId, string> = {
  overview: "/overview",
  "market-analysis": "/market-analysis",
  "ai-signals": "/ai-signals",
  strategies: "/strategies",
  "strategy-new": "/strategies/new",
  approvals: "/approvals",
  positions: "/positions",
  execution: "/execution",
  community: "/community",
  "strategy-builder": "/strategy-builder",
  backtesting: "/backtesting",
  tester: "/tester",
  "portfolio-lab": "/portfolio-lab",
  "paper-trading": "/paper-trading",
  "trade-history": "/trade-history",
  billing: "/billing",
  settings: "/settings",
};

export const pathToPage: Record<string, PageId> = Object.fromEntries(
  Object.entries(pageRouteMap).map(([key, value]) => [value, key as PageId]),
);

/** The page an address belongs to; profiles (/u/<name>) belong to the community, team invites to settings. */
export function pageForPath(pathname: string): PageId {
  return pathToPage[pathname] ?? (pathname.startsWith("/u/") ? "community" : pathname.startsWith("/team/") ? "settings" : "overview");
}

export const navGroups = [
  {
    // Watching markets, acting on signals, and the trades that followed.
    label: "TRADE",
    items: [
      { id: "overview" as const, label: "Overview", icon: LayoutDashboard },
      { id: "ai-signals" as const, label: "Technical Signals", icon: BrainCircuit },
      { id: "market-analysis" as const, label: "Market Analysis", icon: CandlestickChart },
      { id: "approvals" as const, label: "Approvals", icon: ClipboardCheck },
      { id: "positions" as const, label: "Positions", icon: Landmark },
      { id: "execution" as const, label: "Execution Quality", icon: Gauge },
      { id: "paper-trading" as const, label: "Paper Trading", icon: Wallet },
      { id: "trade-history" as const, label: "Trade History", icon: History },
    ],
  },
  {
    // Building, testing and running the user's own rules.
    label: "STRATEGIES",
    items: [
      { id: "strategies" as const, label: "My Strategies", icon: Layers },
      { id: "tester" as const, label: "Strategy Tester", icon: FlaskConical },
      { id: "portfolio-lab" as const, label: "Portfolio Lab", icon: PieChart },
    ],
  },
  {
    // The original hand-coded tools, kept while their features move to the
    // pages above. The official strategies are now presets in My Strategies.
    label: "CLASSIC TOOLS",
    items: [
      { id: "strategy-builder" as const, label: "Official Signal Settings", icon: SlidersHorizontal },
      { id: "backtesting" as const, label: "Classic Backtest", icon: FileChartColumn },
    ],
  },
  {
    // Shown only while the community feature is switched on (see Sidebar).
    label: "COMMUNITY",
    items: [{ id: "community" as const, label: "Community", icon: MessagesSquare }],
  },
  {
    // Broker connections, notifications and security live in Settings.
    label: "ACCOUNT",
    items: [
      // The paid page stays hidden until NEXT_PUBLIC_BILLING_ENABLED=true.
      ...(process.env.NEXT_PUBLIC_BILLING_ENABLED === "true"
        ? [{ id: "billing" as const, label: "Plan & Billing", icon: CreditCard }]
        : []),
      { id: "settings" as const, label: "Settings", icon: Settings },
    ],
  },
];

export const pageTitle: Record<PageId, string> = {
  overview: "Overview",
  "market-analysis": "Market Analysis",
  "ai-signals": "Technical Signals",
  strategies: "My Strategies",
  "strategy-new": "New Strategy",
  approvals: "Approvals",
  positions: "Positions",
  execution: "Execution Quality",
  community: "Community",
  "strategy-builder": "Official Signal Settings",
  backtesting: "Classic Backtest",
  tester: "Strategy Tester",
  "portfolio-lab": "Portfolio Lab",
  "paper-trading": "Paper Trading",
  "trade-history": "Trade History",
  billing: "Plan & Billing",
  settings: "Settings",
};

export const pageDescriptions: Record<PageId, string> = {
  overview: "How the strategy you are viewing is doing: its setups, trades and forward test.",
  "market-analysis": "Charts of the viewed strategy's markets, with what its rules see on each.",
  "ai-signals": "Each market the viewed strategy watches, whether it has a setup, and which rules held.",
  strategies: "Your strategies, what is running, and how each one is doing live.",
  "strategy-new": "Describe a strategy in words, answer six questions, or build it rule by rule.",
  approvals: "Orders your strategies want to place, waiting for your decision.",
  positions: "Every trade your strategies have open: forward tests in paper money, and real broker positions.",
  execution: "What your brokers really give you: slippage on every fill, by account, market and hour.",
  community: "Talk markets and strategies with other traders. Nothing here is financial advice.",
  "strategy-builder": "Choose and tune the official strategy that the classic tools use.",
  backtesting: "Test the official strategies on past prices, with trading costs included.",
  tester: "Test any strategy on history it was not shaped around, with costs included.",
  "portfolio-lab": "Your tested strategies as one account: yearly return, deepest fall, losses that come together, and how much to risk.",
  "paper-trading": "Practise placing trades with no real money at risk.",
  "trade-history": "Every paper trade you took, with your notes on each.",
  billing: "Your plan, what it includes, and how you pay for it.",
  settings: "Your account, notifications, broker connections and security.",
};

/**
 * Pages that load their own data. The shell's market feed and official-signal
 * loop (16 candle requests) is skipped on them so their own requests go first.
 */
export const PAGES_WITHOUT_MARKET_FEED = new Set<PageId>([
  "strategies", "strategy-new", "tester", "portfolio-lab", "execution", "approvals", "positions", "community", "billing", "settings",
]);

/** The nav entry to highlight: a page's own entry, or its parent's. */
export function isNavItemActive(itemId: PageId, page: PageId) {
  return page === itemId || (itemId === "strategies" && page === "strategy-new");
}
