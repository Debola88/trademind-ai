"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { Activity, AlertTriangle, Bell, CandlestickChart, Check, ChevronRight, FileChartColumn, LayoutDashboard, LogOut, Menu, Search, Settings, ShieldCheck, SlidersHorizontal, Wallet, X, CheckCircle2, RotateCcw, PanelLeftClose, PanelLeftOpen, BrainCircuit, History } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { calculateTechnicalIndicators, evaluateSignalRuleScore } from "@/lib/technical-signals";
import { calculateRiskBasedLotSize } from "@trademind/shared/paper-trade-math";
import type {
  AiSignalAnalysis,
  AiSignalRequest,
} from "@trademind/shared/ai-signal-analysis";
import {
  buildTrendPullbackSignal,
  defaultMaxStopAtrByTimeframe,
} from "@trademind/shared/strategy/trend-pullback";
import { buildTrendTradingSignal } from "@trademind/shared/strategy/trend-trading";
import {
  evaluateTradePlanWindow,
  filterClosedCandles,
  isCurrentQuoteFresh,
  validateActualEntryPrice,
  type TradePlanWindowStatus,
} from "@trademind/shared/trade-plan-window";
import type { MarketCandle, MarketDataResponse, PageId, PaperRiskPolicy, Position, Signal } from "@trademind/shared/trademind-types";


type SavedStrategy = {
  pair: string;
  strategy?: "trend-pullback" | "trend-trading";
  maxStopAtrH1?: number;
  maxStopAtrH4?: number;
};

type PendingPaperOrder = {
  pair: string;
  side: "BUY" | "SELL";
  entry: string;
  stop: string;
  target: string;
  quoteTimestamp: string;
  createdAt: number;
};

type CurrentTiingoQuote = {
  bid: number;
  ask: number;
  quoteTimestamp: string;
  fresh: boolean;
};

const pendingPaperOrderStorageKey = "trademind.pending-paper-order";

function isCurrentTiingoQuote(value: unknown): value is CurrentTiingoQuote {
  if (!value || typeof value !== "object") return false;
  const quote = value as Record<string, unknown>;
  return (
    typeof quote.bid === "number" &&
    Number.isFinite(quote.bid) &&
    quote.bid > 0 &&
    typeof quote.ask === "number" &&
    Number.isFinite(quote.ask) &&
    quote.ask >= quote.bid &&
    typeof quote.quoteTimestamp === "string" &&
    Number.isFinite(Date.parse(quote.quoteTimestamp)) &&
    typeof quote.fresh === "boolean"
  );
}

function isPendingPaperOrder(value: unknown): value is PendingPaperOrder {
  if (!value || typeof value !== "object") {
    return false;
  }
  const order = value as Record<string, unknown>;
  return (
    typeof order.pair === "string" &&
    ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"].includes(order.pair) &&
    (order.side === "BUY" || order.side === "SELL") &&
    typeof order.entry === "string" &&
    Number.isFinite(Number(order.entry)) &&
    Number(order.entry) > 0 &&
    typeof order.stop === "string" &&
    Number.isFinite(Number(order.stop)) &&
    Number(order.stop) > 0 &&
    typeof order.target === "string" &&
    Number.isFinite(Number(order.target)) &&
    Number(order.target) > 0 &&
    typeof order.quoteTimestamp === "string" &&
    Number.isFinite(Date.parse(order.quoteTimestamp)) &&
    typeof order.createdAt === "number" &&
    Number.isFinite(order.createdAt) &&
    Date.now() - order.createdAt < 5 * 60 * 1000
  );
}

function isSavedStrategy(value: unknown): value is SavedStrategy {
  if (!value || typeof value !== "object") {
    return false;
  }
  const strategy = value as Record<string, unknown>;
  return (
    typeof strategy.pair === "string" &&
    ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"].includes(strategy.pair) &&
    (strategy.strategy === undefined ||
      strategy.strategy === "trend-pullback" ||
      strategy.strategy === "trend-trading") &&
    (strategy.maxStopAtrH1 === undefined ||
      (typeof strategy.maxStopAtrH1 === "number" &&
        Number.isFinite(strategy.maxStopAtrH1) &&
        strategy.maxStopAtrH1 >= 0.1 &&
        strategy.maxStopAtrH1 <= 10)) &&
    (strategy.maxStopAtrH4 === undefined ||
      (typeof strategy.maxStopAtrH4 === "number" &&
        Number.isFinite(strategy.maxStopAtrH4) &&
        strategy.maxStopAtrH4 >= 0.1 &&
        strategy.maxStopAtrH4 <= 10))
  );
}

function formatNigeriaTime(timestamp: string) {
  return new Intl.DateTimeFormat("en-NG", {
    timeZone: "Africa/Lagos",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(timestamp));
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

function isAiSignalAnalysis(value: unknown): value is AiSignalAnalysis {
  if (!value || typeof value !== "object") return false;
  const analysis = value as Record<string, unknown>;
  return (
    analysis.source === "openai" &&
    ["Strong Buy", "Strong Sell", "Wait / Monitor", "Weak Buy", "Weak Sell"].includes(String(analysis.verdict)) &&
    typeof analysis.confidenceScore === "number" &&
    Number.isFinite(analysis.confidenceScore) &&
    analysis.confidenceScore >= 0 &&
    analysis.confidenceScore <= 100 &&
    typeof analysis.summary === "string" &&
    analysis.summary.trim().length > 0 &&
    Array.isArray(analysis.reasons) &&
    analysis.reasons.length <= 8 &&
    analysis.reasons.every((reason) => typeof reason === "string" && reason.length <= 300) &&
    Array.isArray(analysis.riskFlags) &&
    analysis.riskFlags.length <= 8 &&
    analysis.riskFlags.every((flag) => typeof flag === "string" && flag.length <= 300) &&
    ["Wait", "Monitor", "Consider entry"].includes(String(analysis.suggestedAction)) &&
    ["Entry zone currently confirmed", "Wait for entry-zone confirmation", "No trade"].includes(String(analysis.entryTiming)) &&
    (
      [analysis.suggestedEntry, analysis.suggestedStopLoss, analysis.suggestedTakeProfit].every(
        (price) => price === null,
      ) ||
      [analysis.suggestedEntry, analysis.suggestedStopLoss, analysis.suggestedTakeProfit].every(
        (price) => typeof price === "number" && Number.isFinite(price) && price > 0,
      )
    ) &&
    [analysis.suggestedEntry, analysis.suggestedStopLoss, analysis.suggestedTakeProfit].every(
      (price) => price === null || (typeof price === "number" && Number.isFinite(price)),
    )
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

function isMarketDataResponse(value: unknown): value is MarketDataResponse {
  if (!value || typeof value !== "object") return false;
  const response = value as Record<string, unknown>;
  const freshness = response.freshness;
  return (
    typeof response.symbol === "string" &&
    typeof response.interval === "string" &&
    typeof response.source === "string" &&
    (response.fetchedAt === null || typeof response.fetchedAt === "string") &&
    typeof response.latestCandleAt === "string" &&
    (response.latestClosedCandleAt === null || typeof response.latestClosedCandleAt === "string") &&
    (response.latestClosedCandleCloseAt === null || typeof response.latestClosedCandleCloseAt === "string") &&
    typeof response.storedPrice === "number" &&
    Number.isFinite(response.storedPrice) &&
    response.priceType === "STORED_CANDLE_CLOSE" &&
    !!freshness &&
    typeof freshness === "object" &&
    "status" in freshness &&
    (freshness.status === "FRESH" || freshness.status === "STALE") &&
    "reason" in freshness &&
    typeof freshness.reason === "string" &&
    "candleAgeMs" in freshness &&
    (freshness.candleAgeMs === null || typeof freshness.candleAgeMs === "number") &&
    "fetchAgeMs" in freshness &&
    (freshness.fetchAgeMs === null || typeof freshness.fetchAgeMs === "number") &&
    "candles" in response &&
    isMarketCandleList(response.candles)
  );
}

function isRuleComparisonMetrics(value: unknown) {
  if (!value || typeof value !== "object") return false;
  const metrics = value as Record<string, unknown>;
  const nonNegativeFields = [
    "totalTrades",
    "closedTrades",
    "winRatePct",
    "maxDrawdownPct",
    "targetsReached",
    "targetReachPct",
  ];
  return (
    nonNegativeFields.every(
    (key) =>
      typeof metrics[key] === "number" &&
      Number.isFinite(metrics[key]) &&
      metrics[key] >= 0,
    ) &&
    typeof metrics.avgR === "number" &&
    Number.isFinite(metrics.avgR) &&
    typeof metrics.totalTrades === "number" &&
    typeof metrics.closedTrades === "number" &&
    typeof metrics.targetsReached === "number" &&
    typeof metrics.targetReachPct === "number" &&
    metrics.closedTrades <= metrics.totalTrades &&
    metrics.targetsReached <= metrics.closedTrades &&
    metrics.targetReachPct <= 100
  );
}

function isRuleComparison(value: unknown) {
  if (!value || typeof value !== "object") return false;
  const comparison = value as Record<string, unknown>;
  const limits = comparison.maxStopAtrByTimeframe;
  return (
    isRuleComparisonMetrics(comparison.baseline) &&
    isRuleComparisonMetrics(comparison.revised) &&
    !!limits &&
    typeof limits === "object" &&
    "H1" in limits &&
    typeof limits.H1 === "number" &&
    Number.isFinite(limits.H1) &&
    limits.H1 > 0 &&
    "H4" in limits &&
    typeof limits.H4 === "number" &&
    Number.isFinite(limits.H4) &&
    limits.H4 > 0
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
        ["Target", "Stop", "Reversal", "Open"].includes(trade.result),
    ) &&
    Array.isArray(result.equityCurve) &&
    result.equityCurve.every(
      (point) =>
        point &&
        typeof point.time === "string" &&
        typeof point.value === "number" &&
        Number.isFinite(point.value),
    ) &&
    (result.ruleComparison === undefined ||
      isRuleComparison(result.ruleComparison))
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

const pageRouteMap: Record<PageId, string> = {
  overview: "/overview",
  "market-analysis": "/market-analysis",
  "ai-signals": "/ai-signals",
  "strategy-builder": "/strategy-builder",
  backtesting: "/backtesting",
  "paper-trading": "/paper-trading",
  "trade-history": "/trade-history",
  settings: "/settings",
};

const pathToPage: Record<string, PageId> = Object.fromEntries(
  Object.entries(pageRouteMap).map(([key, value]) => [value, key as PageId]),
);

export default function TradeMindApp({ defaultPage = "overview" }: { defaultPage?: PageId }) {
  const pathname = usePathname();
  const router = useRouter();
  const currentPage = pathToPage[pathname] ?? defaultPage;
  const [page, setPage] = useState<PageId>(currentPage);
  const [mobileNav, setMobileNav] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [timeframe, setTimeframe] = useState("1H");
  const [pair, setPair] = useState("EUR/USD");
  const [signals, setSignals] = useState<Signal[]>([]);
  const [aiSignalRequests, setAiSignalRequests] = useState<Record<string, AiSignalRequest>>({});
  const [analyzingSignals, setAnalyzingSignals] = useState<Record<string, boolean>>({});
  const [aiAnalysisErrors, setAiAnalysisErrors] = useState<Record<string, string>>({});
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
        pair: "EUR/USD",
        strategy: "trend-pullback",
      },
      isSavedStrategy,
    );
  const [backtestRun, setBacktestRun, backtestStorageError] =
    useLocalStorageState<BacktestResult | null>(
      "trademind.latest-backtest.v7",
      null,
      isOptionalBacktestResult,
    );
  const [period, setPeriod] = useState("30D");
  const [search, setSearch] = useState("");
  const [tradeSide, setTradeSide] = useState<"BUY" | "SELL">("BUY");
  const [tradePair, setTradePair] = useState("EUR/USD");
  const [tradeSize, setTradeSize] = useState("0.00");
  const [autoSizePaperTrade, setAutoSizePaperTrade] = useState(true);
  const [tradeEntry, setTradeEntry] = useState("");
  const [tradeStop, setTradeStop] = useState("");
  const [tradeTarget, setTradeTarget] = useState("");
  const [notice, setNotice] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [accountEmail, setAccountEmail] = useState("");
  const persistenceError = strategyStorageError ?? backtestStorageError;
  const strategyMode = savedStrategy.strategy ?? "trend-pullback";
  const maxStopAtrH1 =
    savedStrategy.maxStopAtrH1 ?? defaultMaxStopAtrByTimeframe.H1;
  const maxStopAtrH4 =
    savedStrategy.maxStopAtrH4 ?? defaultMaxStopAtrByTimeframe.H4;

  useEffect(() => {
    if (!autoSizePaperTrade || !paperRiskPolicy) {
      return;
    }
    const entry = Number(tradeEntry);
    const stop = Number(tradeStop);
    if (
      !Number.isFinite(entry) ||
      !Number.isFinite(stop) ||
      entry <= 0 ||
      stop <= 0 ||
      entry === stop
    ) {
      return;
    }
    const size = calculateRiskBasedLotSize({
      symbol: tradePair,
      entry,
      stop,
      maxRiskUsd: paperRiskPolicy.maxRiskUsd,
    });
    setTradeSize(size.toFixed(2));
  }, [
    autoSizePaperTrade,
    paperRiskPolicy,
    tradeEntry,
    tradePair,
    tradeStop,
  ]);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/session", { cache: "no-store" })
      .then(async (response) => {
        if (response.status === 401) {
          window.location.assign("/login");
          return null;
        }
        if (!response.ok) {
          throw new Error("Unable to load the signed-in account.");
        }
        return response.json() as Promise<{ user?: { email?: string } }>;
      })
      .then((payload) => {
        if (active && typeof payload?.user?.email === "string") {
          setAccountEmail(payload.user.email);
        }
      })
      .catch((error: unknown) => {
        console.error("Unable to load the signed-in account.", error);
      });
    return () => {
      active = false;
    };
  }, []);

  async function signOut() {
    setSigningOut(true);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) {
        throw new Error("Sign-out request failed.");
      }
      window.location.assign("/login");
    } catch {
      setNotice("Unable to sign out right now. Please try again.");
      setSigningOut(false);
    }
  }

  useEffect(() => {
    if (!mobileNav) {
      return;
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileNav(false);
      }
    }

    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mobileNav]);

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
      const pairs: AiSignalRequest["pair"][] = ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"];
      const intradayCandles: Record<string, MarketCandle[]> = {};
      const fourHourCandles: Record<string, MarketCandle[]> = {};
      const monitorCandles: Record<string, MarketCandle[]> = {};
      const dailyCandles: Record<string, MarketCandle[]> = {};
      const marketFeeds: Record<string, MarketDataResponse> = {};
      const analysisRequests: Record<string, AiSignalRequest> = {};
      const errors: string[] = [];

      await Promise.all(
        pairs.flatMap((symbol) => [
          fetch(`/api/market?${new URLSearchParams({ symbol, timeframe: "1H" })}`, {
            cache: "no-store",
          }).then(async (response) => {
            const payload: unknown = await response.json();
            if (!response.ok || !isMarketDataResponse(payload)) {
              const message = payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
                ? payload.error
                : `Unable to load ${symbol} hourly candles.`;
              throw new Error(message);
            }
            intradayCandles[symbol] = payload.candles;
            marketFeeds[`${symbol}|1h`] = payload;
          }),
          fetch(`/api/market?${new URLSearchParams({ symbol, timeframe: "4H" })}`, {
            cache: "no-store",
          }).then(async (response) => {
            const payload: unknown = await response.json();
            if (!response.ok || !isMarketDataResponse(payload)) {
              const message = payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
                ? payload.error
                : `Unable to load ${symbol} four-hour candles.`;
              throw new Error(message);
            }
            fourHourCandles[symbol] = payload.candles;
            marketFeeds[`${symbol}|4h`] = payload;
          }).catch((error) => {
            errors.push(error instanceof Error ? error.message : `Unable to load ${symbol} four-hour candles.`);
          }),
          fetch(`/api/market?${new URLSearchParams({ symbol, timeframe: "1D" })}`, {
            cache: "no-store",
          }).then(async (response) => {
            const payload: unknown = await response.json();
            if (!response.ok || !isMarketDataResponse(payload)) {
              const message = payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
                ? payload.error
                : `Unable to load ${symbol} daily candles.`;
              throw new Error(message);
            }
            dailyCandles[symbol] = payload.candles;
            marketFeeds[`${symbol}|1day`] = payload;
          }),
          fetch(`/api/market?${new URLSearchParams({ symbol, timeframe: "15min" })}`, {
            cache: "no-store",
          }).then(async (response) => {
            const payload: unknown = await response.json();
            if (!response.ok || !isMarketDataResponse(payload)) {
              const message = payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
                ? payload.error
                : `Unable to load ${symbol} 15-minute monitoring candles.`;
              throw new Error(message);
            }
            monitorCandles[symbol] = payload.candles;
            marketFeeds[`${symbol}|15min`] = payload;
          }).catch((error) => {
            errors.push(error instanceof Error ? error.message : `Unable to load ${symbol} 15-minute monitoring candles.`);
          }),
        ]),
      ).catch((error) => {
        const message = error instanceof Error ? error.message : "Unknown data error.";
        errors.push(message);
      });

      if (active) {
        const signalsFromStrategy = await Promise.all(
          pairs.flatMap(async (pair) => {
            const daily: MarketCandle[] = dailyCandles[pair] ?? [];
            const nowMs = Date.now();
            const hourly = filterClosedCandles(
              intradayCandles[pair] ?? [],
              60 * 60 * 1000,
              nowMs,
            );
            const completedFourHour = filterClosedCandles(
              fourHourCandles[pair] ?? [],
              4 * 60 * 60 * 1000,
              nowMs,
            );
            const completedDaily = filterClosedCandles(
              daily,
              24 * 60 * 60 * 1000,
              nowMs,
            );
            const completedMonitoringCandles = filterClosedCandles(
              monitorCandles[pair] ?? [],
              15 * 60 * 1000,
              nowMs,
            );
            if (hourly.length === 0 && completedFourHour.length === 0 && daily.length === 0) {
              return [];
            }

            const strategyOptions = {
              symbol: pair,
              dailyCandles: completedDaily,
              h4Candles: completedFourHour,
              h1Candles: hourly,
              generatedAt: new Date(nowMs).toISOString(),
              maxStopAtrByTimeframe: {
                H1: savedStrategy.maxStopAtrH1 ??
                  defaultMaxStopAtrByTimeframe.H1,
                H4: savedStrategy.maxStopAtrH4 ??
                  defaultMaxStopAtrByTimeframe.H4,
              },
            };
            const strategyName: Signal["strategyName"] = strategyMode === "trend-trading"
              ? "Trend Trading"
              : "Trend Pullback";
            const trendSignal = strategyMode === "trend-trading"
              ? buildTrendTradingSignal(strategyOptions)
              : buildTrendPullbackSignal({
                  ...strategyOptions,
                  accountRiskPercent: 1,
                });
            if (typeof trendSignal.reason !== "string") {
              throw new Error(`${strategyName} returned no explanation for ${pair}.`);
            }

            const entryCandles = trendSignal.entryTimeframe === "H4"
              ? completedFourHour
              : hourly;
            const entryDataTimeframe = trendSignal.entryTimeframe === "H4"
              ? "4h"
              : "1h";
            const dailyFeed = marketFeeds[`${pair}|1day`];
            const entryFeed = marketFeeds[`${pair}|${entryDataTimeframe}`];
            const monitoringFeed = marketFeeds[`${pair}|15min`];
            const latestStoredPriceCandle = completedMonitoringCandles.at(-1) ?? null;
            const monitorCloseAt = latestStoredPriceCandle
              ? Date.parse(latestStoredPriceCandle.time) + 15 * 60 * 1000
              : null;
            const monitorCloseAgeMs = monitorCloseAt == null
              ? null
              : nowMs - monitorCloseAt;
            const strategyFeedsFresh =
              dailyFeed?.freshness.status === "FRESH" &&
              entryFeed?.freshness.status === "FRESH";
            const monitoringFeedFresh =
              monitoringFeed?.freshness.status === "FRESH" &&
              monitorCloseAgeMs !== null &&
              monitorCloseAgeMs >= 0 &&
              monitorCloseAgeMs <= 20 * 60 * 1000;
            const freshnessReason = !dailyFeed || dailyFeed.freshness.status !== "FRESH"
              ? "Daily trend candles are stale or their database sync is unavailable."
              : !entryFeed || entryFeed.freshness.status !== "FRESH"
                ? `${entryDataTimeframe.toUpperCase()} setup candles are stale or their database sync is unavailable.`
                : "Daily trend and entry timeframe data are fresh.";
            const dataFreshness: NonNullable<Signal["dataFreshness"]> = {
              status: strategyFeedsFresh ? "FRESH" : "STALE",
              reason: freshnessReason,
              dailyFetchedAt: dailyFeed?.fetchedAt ?? null,
              entryFetchedAt: entryFeed?.fetchedAt ?? null,
              monitoringFetchedAt: monitoringFeed?.fetchedAt ?? null,
              latestDailyCandleAt: dailyFeed?.latestCandleAt ?? null,
              latestDailyCandleCloseAt: dailyFeed?.latestClosedCandleCloseAt ?? null,
              latestEntryCandleAt: entryFeed?.latestCandleAt ?? null,
              latestEntryCandleCloseAt: entryFeed?.latestClosedCandleCloseAt ?? null,
              latestMonitoringCandleAt: monitoringFeed?.latestCandleAt ?? null,
              latestMonitoringCandleCloseAt: monitoringFeed?.latestClosedCandleCloseAt ?? null,
              storedPrice: latestStoredPriceCandle?.close ?? null,
              storedPriceAt: monitorCloseAt == null
                ? null
                : new Date(monitorCloseAt).toISOString(),
            };
            const direction: Signal["direction"] = strategyFeedsFresh
              ? trendSignal.direction
              : "WAIT";
            const indicatorSet = entryCandles.length >= 60
              ? calculateTechnicalIndicators(entryCandles)
              : { ema20: 0, ema50: 0, rsi14: 50, atr14: 0 };
            const entryDurationMs = trendSignal.entryTimeframe === "H4"
              ? 4 * 60 * 60 * 1000
              : 60 * 60 * 1000;
            const lastCompletedEntryCandle = trendSignal.entryTimeframe === "H4"
              ? completedFourHour.at(-1)
              : hourly.at(-1);
            const validFromMs = lastCompletedEntryCandle
              ? Date.parse(lastCompletedEntryCandle.time) + entryDurationMs
              : null;
            const validUntilMs = validFromMs == null
              ? null
              : validFromMs + entryDurationMs;
            const planDirection = direction === "BUY" || direction === "SELL"
              ? direction
              : null;
            const windowEvaluation = planDirection != null &&
                trendSignal.entryMin != null &&
                trendSignal.entryMax != null &&
                trendSignal.stopLoss != null &&
                trendSignal.takeProfit != null &&
                validFromMs != null &&
                validUntilMs != null
              ? evaluateTradePlanWindow({
                  direction: planDirection,
                  entryMin: trendSignal.entryMin,
                  entryMax: trendSignal.entryMax,
                  stopLoss: trendSignal.stopLoss,
                  takeProfit: trendSignal.takeProfit,
                  validFromMs,
                  validUntilMs,
                  monitorCandles: completedMonitoringCandles,
                  nowMs,
                })
              : null;
            const fallbackPrice = completedMonitoringCandles.at(-1)?.close ??
              lastCompletedEntryCandle?.close ??
              hourly.at(-1)?.close ??
              completedFourHour.at(-1)?.close ??
              completedDaily.at(-1)?.close ??
              0;
            const midpointEntry =
              trendSignal.entryMin != null && trendSignal.entryMax != null
                ? (trendSignal.entryMin + trendSignal.entryMax) / 2
                : fallbackPrice;
            const price = windowEvaluation?.latestPrice ?? fallbackPrice;
            const stopValue = trendSignal.stopLoss ?? (fallbackPrice * (1 - 0.003));
            const targetValue = trendSignal.takeProfit ?? (fallbackPrice * (1 + 0.006));
            const entryValue = windowEvaluation?.status === "READY"
              ? windowEvaluation.latestPrice ?? midpointEntry
              : midpointEntry;
            const currentRewardRisk = trendSignal.stopLoss != null &&
                trendSignal.takeProfit != null &&
                trendSignal.direction !== "WAIT"
              ? Math.abs(targetValue - entryValue) /
                Math.max(Math.abs(entryValue - stopValue), 0.0000001)
              : trendSignal.riskReward;
            const validFrom = validFromMs == null ? undefined : new Date(validFromMs).toISOString();
            const validUntil = validUntilMs == null ? undefined : new Date(validUntilMs).toISOString();

            const signalRsi14 =
              "rsi14" in trendSignal && typeof trendSignal.rsi14 === "number"
                ? trendSignal.rsi14
                : indicatorSet.rsi14;
            const stochasticK =
              "stochasticK" in trendSignal &&
              typeof trendSignal.stochasticK === "number"
                ? trendSignal.stochasticK
                : null;
            const stochasticD =
              "stochasticD" in trendSignal &&
              typeof trendSignal.stochasticD === "number"
                ? trendSignal.stochasticD
                : null;
            const dailyTrend: "Bullish" | "Bearish" | "Neutral" =
              trendSignal.trendDirection === "BUY"
                ? "Bullish"
                : trendSignal.trendDirection === "SELL"
                  ? "Bearish"
                  : "Neutral";
            const pullbackDetected: Signal["pullbackDetected"] =
              !trendSignal.pullbackEvaluated
                ? "Not evaluated"
                : trendSignal.pullbackConfirmed
                  ? "Detected"
                  : "Not detected";
            const entryConfirmation: Signal["entryConfirmation"] =
              !strategyFeedsFresh || !monitoringFeedFresh
                ? "Stale data"
                : windowEvaluation?.status === "READY"
                ? "Confirmed"
                : windowEvaluation?.status === "STALE"
                  ? "Stale data"
                  : direction === "WAIT"
                    ? "Not monitored"
                    : "Waiting";
            const riskValidation: "Passed" | "Failed" =
              direction !== "WAIT" &&
              trendSignal.stopLoss != null &&
              trendSignal.takeProfit != null &&
              trendSignal.riskReward != null &&
              trendSignal.riskReward >= 1.5 &&
              Number.isFinite(trendSignal.stopLoss) &&
              Number.isFinite(trendSignal.takeProfit) &&
              (direction === "BUY"
                ? trendSignal.stopLoss < midpointEntry &&
                  trendSignal.takeProfit > midpointEntry
                : trendSignal.stopLoss > midpointEntry &&
                  trendSignal.takeProfit < midpointEntry)
                ? "Passed"
                : "Failed";
            const passedSetupChecks = [
              dailyTrend !== "Neutral",
              pullbackDetected === "Detected",
              riskValidation === "Passed",
            ].filter(Boolean).length;
            const ruleScore = evaluateSignalRuleScore({
              strategyName,
              direction,
              dailyTrend,
              pullbackDetected,
              entryConfirmation,
              riskValidation,
              passed: passedSetupChecks,
              total: 3,
              rsi14: signalRsi14,
            });
            const signalTime =
              trendSignal.candleTime ??
              lastCompletedEntryCandle?.time ??
              new Date(nowMs).toISOString();
            const entryTimeframe =
              trendSignal.entryTimeframe === "H4" ? "H4" as const : "H1" as const;
            const signalKey =
              `${pair}|${entryTimeframe}|${Date.parse(signalTime)}`;
            const signalRequest = {
              signalKey,
              signalTime,
              strategyName,
              pair,
              entryTimeframe,
              ruleGrade: ruleScore.ruleGrade,
              dailyCandles: completedDaily.slice(-60),
              entryCandles: entryCandles.slice(-100),
              monitoringCandles: completedMonitoringCandles.slice(-20),
              entryMin: trendSignal.entryMin,
              entryMax: trendSignal.entryMax,
              entryStatus: (!strategyFeedsFresh || !monitoringFeedFresh) &&
                  trendSignal.direction !== "WAIT"
                ? "STALE"
                : windowEvaluation?.status ?? null,
              stochasticK,
              stochasticD,
              direction,
              dailyTrend,
              pullbackDetected,
              entryConfirmation,
              riskValidation,
              rsi14: signalRsi14,
              atr14: indicatorSet.atr14,
              price,
              stop: stopValue,
              target: targetValue,
              ruleScore: ruleScore.ruleScore,
            } satisfies AiSignalRequest;
            analysisRequests[pair] = signalRequest;

            return [{
              signalKey,
              signalTime,
              strategyName,
              pair,
              direction,
              timeframe: trendSignal.entryTimeframe === "WAIT" ? "1H" : trendSignal.entryTimeframe,
              passed: passedSetupChecks,
              total: 3,
              rr: currentRewardRisk != null ? `1:${currentRewardRisk.toFixed(1)}` : "—",
              regime: trendSignal.direction === "WAIT" ? "Neutral" : "Trending",
              note: !strategyFeedsFresh
                ? `STRATEGY DATA STALE — ${freshnessReason}`
                : !monitoringFeedFresh
                  ? `SETUP AVAILABLE — 15-minute entry monitoring is stale. Refresh monitoring data before confirming an entry. ${trendSignal.reason}`
                  : trendSignal.reason,
              time: lastCompletedEntryCandle
                ? new Date(Date.parse(lastCompletedEntryCandle.time) + entryDurationMs).toISOString()
                : daily.at(-1)?.time ?? new Date().toISOString(),
              price,
              ema20: indicatorSet.ema20,
              ema50: indicatorSet.ema50,
              rsi14: signalRsi14,
              atr14: indicatorSet.atr14,
              stochasticK: stochasticK ?? undefined,
              stochasticD: stochasticD ?? undefined,
              candleCount: entryCandles.length,
              entry: entryValue,
              stop: stopValue,
              target: targetValue,
              targetBasis: typeof trendSignal.targetBasis === "string"
                ? trendSignal.targetBasis
                : undefined,
              entryMin: trendSignal.entryMin ?? undefined,
              entryMax: trendSignal.entryMax ?? undefined,
              validFrom,
              validUntil,
              entryStatus: !strategyFeedsFresh && trendSignal.direction !== "WAIT"
                ? "STALE"
                : trendSignal.direction === "WAIT"
                  ? undefined
                  : windowEvaluation?.status === "MISSED" ||
                      windowEvaluation?.status === "INVALIDATED" ||
                      windowEvaluation?.status === "EXPIRED"
                    ? windowEvaluation.status
                    : !monitoringFeedFresh
                      ? "STALE"
                      : (windowEvaluation?.status as TradePlanWindowStatus | undefined) ?? "STALE",
              monitorPrice: windowEvaluation?.latestPrice ?? undefined,
              monitorTime: windowEvaluation?.latestObservedAt ?? undefined,
              dailyTrend,
              pullbackDetected,
              entryConfirmation,
              riskValidation,
              dataFreshness,
              finalDecision: direction,
              ruleScore: ruleScore.ruleScore,
              ruleGrade: ruleScore.ruleGrade,
              rationale: ruleScore.rationale,
            } satisfies Signal];
          }),
        );

        const flattenedSignals = signalsFromStrategy.flat();

        const signalLogFailures = await Promise.all(
          flattenedSignals
            .filter(
              (signal) =>
                signal.direction !== "WAIT" &&
                signal.riskValidation === "Passed" &&
                signal.dataFreshness?.status === "FRESH" &&
                signal.entryMin != null &&
                signal.entryMax != null,
            )
            .map(async (signal) => {
              if (signal.entryMin == null || signal.entryMax == null) return null;
              const entry = (signal.entryMin + signal.entryMax) / 2;
              const response = await fetch("/api/signals/log", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  signalKey: signal.signalKey,
                  signalTime: signal.signalTime,
                  symbol: signal.pair,
                  direction: signal.direction,
                  strategyName: signal.strategyName,
                  entryTimeframe: signal.timeframe,
                  entry,
                  stop: signal.stop,
                  target: signal.target,
                  ruleScore: signal.ruleScore,
                  ruleGrade: signal.ruleGrade,
                  setup: {
                    trend: signal.dailyTrend,
                    pullback: signal.pullbackDetected,
                    entryConfirmation: signal.entryConfirmation,
                    riskValidation: signal.riskValidation,
                    riskReward: signal.rr,
                    reason: signal.note,
                    targetBasis: signal.targetBasis ?? null,
                  },
                }),
                cache: "no-store",
              });
              if (!response.ok) {
                const payload: unknown = await response.json().catch(() => ({}));
                const detail =
                  payload &&
                  typeof payload === "object" &&
                  "error" in payload &&
                  typeof payload.error === "string"
                    ? payload.error
                    : `HTTP ${response.status}`;
                return `${signal.pair} signal log failed: ${detail}`;
              }
              return null;
            }),
        );
        errors.push(...signalLogFailures.filter((failure): failure is string => failure !== null));
        setSignals(flattenedSignals);
        setAiSignalRequests(analysisRequests);
        setAiAnalysisErrors({});
        setSignalsError(
          errors.length === 0
            ? null
            : Object.keys(intradayCandles).length === 0 && Object.keys(dailyCandles).length === 0
              ? `No pair data loaded. ${errors.join(" ")}`
              : `Partial signal data: ${errors.join(" ")} Showing results only for pairs that loaded successfully.`,
        );
        setSignalsLoading(false);
      }
    }
    void refreshSignals();
    const interval = window.setInterval(() => void refreshSignals(), 10 * 60 * 1000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [strategyMode, maxStopAtrH1, maxStopAtrH4]);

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

  async function fetchAiSignalAnalysis(request: AiSignalRequest): Promise<AiSignalAnalysis> {
    try {
      const response = await fetch("/api/ai/signal-analysis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
        cache: "no-store",
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(
          payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
            ? payload.error
            : "OpenAI signal review is unavailable.",
        );
      }
      if (!isAiSignalAnalysis(payload)) {
        throw new Error("OpenAI returned an incomplete signal review.");
      }
      return payload;
    } catch (error) {
      throw new Error(
        error instanceof Error ? error.message : "OpenAI signal review failed.",
      );
    }
  }

  async function requestAiAnalysis(signal: Signal) {
    const request = aiSignalRequests[signal.pair];
    if (!request) {
      setAiAnalysisErrors((current) => ({
        ...current,
        [signal.pair]: "Refresh the signal data before requesting an AI review.",
      }));
      return;
    }

    setAnalyzingSignals((current) => ({ ...current, [signal.pair]: true }));
    setAiAnalysisErrors((current) => ({ ...current, [signal.pair]: "" }));
    try {
      const analysis = await fetchAiSignalAnalysis(request);
      setSignals((current) =>
        current.map((item) =>
          item.pair === signal.pair ? { ...item, aiAnalysis: analysis } : item,
        ),
      );
      setSelectedSignal((current) =>
        current?.pair === signal.pair
          ? { ...current, aiAnalysis: analysis }
          : current,
      );
    } catch (error) {
      setAiAnalysisErrors((current) => ({
        ...current,
        [signal.pair]: error instanceof Error ? error.message : "OpenAI signal review failed.",
      }));
    } finally {
      setAnalyzingSignals((current) => ({ ...current, [signal.pair]: false }));
    }
  }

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

  useEffect(() => {
    setPage(currentPage);
  }, [currentPage]);

  useEffect(() => {
    if (currentPage !== "paper-trading") {
      return;
    }

    try {
      const savedOrder = sessionStorage.getItem(pendingPaperOrderStorageKey);
      if (!savedOrder) {
        return;
      }

      sessionStorage.removeItem(pendingPaperOrderStorageKey);
      const parsedOrder: unknown = JSON.parse(savedOrder);
      if (!isPendingPaperOrder(parsedOrder)) {
        return;
      }

      const levelsMatchSide =
        parsedOrder.side === "BUY"
          ? Number(parsedOrder.stop) < Number(parsedOrder.entry) &&
            Number(parsedOrder.target) > Number(parsedOrder.entry)
          : Number(parsedOrder.stop) > Number(parsedOrder.entry) &&
            Number(parsedOrder.target) < Number(parsedOrder.entry);
      if (!levelsMatchSide) {
        return;
      }

      setTradePair(parsedOrder.pair);
      setTradeSide(parsedOrder.side);
      setTradeEntry(parsedOrder.entry);
      setTradeStop(parsedOrder.stop);
      setTradeTarget(parsedOrder.target);
      setAutoSizePaperTrade(true);
      notify(`${parsedOrder.pair} signal levels loaded into the paper order.`);
    } catch (error) {
      console.error("Unable to restore the pending paper order.", error);
      notify("The paper order could not be loaded. Please select the signal again.");
    }
  }, [currentPage]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(min-width: 760px)");
    const handleLayoutChange = () => {
      if (mediaQuery.matches) {
        setMobileNav(false);
      }
    };

    handleLayoutChange();
    mediaQuery.addEventListener("change", handleLayoutChange);
    return () => mediaQuery.removeEventListener("change", handleLayoutChange);
  }, []);

  function go(next: PageId) {
    setPage(next);
    setMobileNav(false);
    setSelectedSignal(null);
    setNotice("");
    router.push(pageRouteMap[next]);
  }
  function notify(message: string) {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 3500);
  }
  function acceptSignal(
    signal: Signal,
    actualEntry: number,
    quoteTimestamp: string,
  ) {
    if (signal.direction === "WAIT") {
      notify(
        "This setup is waiting for confirmation and cannot be accepted yet.",
      );
      return;
    }
    if (signal.dataFreshness?.status !== "FRESH") {
      notify("Daily or entry-timeframe strategy data is stale. Refresh before accepting this setup.");
      return;
    }
    if (!isCurrentQuoteFresh(quoteTimestamp)) {
      notify("The Tiingo quote is unavailable or older than 60 seconds. Refresh the quote before continuing.");
      return;
    }
    const entryValidation = validateActualEntryPrice({
      direction: signal.direction,
      actualEntry,
      entryMin: signal.entryMin ?? Number.NaN,
      entryMax: signal.entryMax ?? Number.NaN,
      stopLoss: signal.stop,
      takeProfit: signal.target,
    });
    if (!entryValidation.valid) {
      notify(entryValidation.reason);
      return;
    }
    const now = Date.now();
    const validFrom = signal.validFrom ? Date.parse(signal.validFrom) : NaN;
    const validUntil = signal.validUntil ? Date.parse(signal.validUntil) : NaN;
    if (
      !Number.isFinite(validFrom) ||
      !Number.isFinite(validUntil) ||
      now < validFrom ||
      now >= validUntil ||
      ["MISSED", "INVALIDATED", "EXPIRED"].includes(signal.entryStatus ?? "")
    ) {
      notify("This setup is outside its valid entry window or has already been invalidated. Wait for a new setup.");
      return;
    }

    if (
      !Number.isFinite(signal.entry) ||
      !Number.isFinite(signal.stop) ||
      !Number.isFinite(signal.target) ||
      signal.entry <= 0 ||
      signal.stop <= 0 ||
      signal.target <= 0
    ) {
      notify(
        "This signal is missing valid order levels. Refresh the market data and try again.",
      );
      return;
    }

    try {
      sessionStorage.setItem(
        pendingPaperOrderStorageKey,
        JSON.stringify({
          pair: signal.pair,
          side: signal.direction,
          entry: formatPrice(signal.pair, actualEntry),
          stop: formatPrice(signal.pair, signal.stop),
          target: formatPrice(signal.pair, signal.target),
          quoteTimestamp,
          createdAt: Date.now(),
        } satisfies PendingPaperOrder),
      );
    } catch (error) {
      console.error("Unable to save the pending paper order.", error);
      notify("The paper order could not be loaded. Please check browser storage and try again.");
      return;
    }

    setSelectedSignal(null);
    go("paper-trading");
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
        <div
          aria-hidden="true"
          className="mobile-scrim"
          onClick={() => setMobileNav(false)}
        />
      )}
      <aside
        id="primary-sidebar"
        aria-label="Primary navigation"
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
          {(!collapsed || mobileNav) && (
            <div className="brand-copy">
              <strong>
                TradeMind <span>AI</span>
              </strong>
              <small>FOREX INTELLIGENCE</small>
            </div>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="sidebar-collapse h-8 w-8 rounded-md border border-slate-700/80 bg-slate-900/60 text-slate-300 hover:bg-slate-800 hover:text-white"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((v) => !v)}
          >
            {collapsed ? (
              <PanelLeftOpen size={16} />
            ) : (
              <PanelLeftClose size={16} />
            )}
          </Button>
        </div>
        <div className="sidebar-scroll">
          {navGroups.map((group) => (
            <div className="nav-group" key={group.label}>
              {(!collapsed || mobileNav) && (
                <div className="nav-label">{group.label}</div>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = page === item.id;
                return (
                  <Link
                    key={item.id}
                    href={pageRouteMap[item.id]}
                    title={collapsed ? item.label : undefined}
                    onClick={() => {
                      setPage(item.id);
                      setMobileNav(false);
                    }}
                    className={cx("nav-item", isActive && "active")}
                    aria-current={isActive ? "page" : undefined}
                  >
                    <Icon size={17} />
                    {(!collapsed || mobileNav) && <span>{item.label}</span>}
                    {(!collapsed || mobileNav) && isActive && (
                      <span className="active-indicator" />
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </div>
        {(!collapsed || mobileNav) && (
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
              <div className="avatar">
                {accountEmail ? accountEmail.slice(0, 2).toUpperCase() : "TM"}
              </div>
              <div className="profile-copy">
                <strong title={accountEmail || "Signed-in account"}>
                  {accountEmail || "Signed-in account"}
                </strong>
                <small>Workspace member</small>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-md border border-slate-700/80 bg-slate-900/60 text-slate-300 hover:bg-slate-800 hover:text-white"
                aria-label="Open settings"
                onClick={() => go("settings")}
              >
                <Settings size={16} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-md border border-slate-700/80 bg-slate-900/60 text-slate-300 hover:bg-slate-800 hover:text-white"
                aria-label="Sign out"
                disabled={signingOut}
                onClick={signOut}
              >
                <LogOut size={16} />
              </Button>
            </div>
          </div>
        )}
      </aside>

      <div className={cx("main-shell", collapsed && "main-shell-collapsed")}>
        <header className="topbar">
          <div className="topbar-left">
            <Button
              variant="ghost"
              size="icon"
              className="mobile-menu h-9 w-9 rounded-md border border-slate-700/80 bg-slate-900/60 text-slate-200 hover:bg-slate-800"
              aria-label={mobileNav ? "Close navigation" : "Open navigation"}
              aria-controls="primary-sidebar"
              aria-expanded={mobileNav}
              onClick={() => setMobileNav((value) => !value)}
            >
              <Menu size={19} />
            </Button>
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
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 rounded-md border border-slate-700/80 bg-slate-900/60 text-slate-200 hover:bg-slate-800"
              aria-label="Search"
              onClick={() => {
                const el = document.getElementById("global-search");
                el?.focus();
              }}
            >
              <Search size={17} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="notification-button relative h-9 w-9 rounded-md border border-slate-700/80 bg-slate-900/60 text-slate-200 hover:bg-slate-800"
              aria-label="Notifications"
              onClick={() => notify("You are all caught up.")}
            >
              <Bell size={17} />
              <i />
            </Button>
            <Button
              variant="ghost"
              className="h-9 gap-2 rounded-md border border-slate-700/80 bg-slate-900/60 px-3 text-slate-200 hover:bg-slate-800"
              aria-label="Sign out"
              disabled={signingOut}
              onClick={signOut}
            >
              <LogOut size={16} />
              <span className="hidden sm:inline">
                {signingOut ? "Signing out…" : "Sign out"}
              </span>
            </Button>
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
              <Button
                variant="secondary"
                onClick={() => window.location.reload()}
                className="h-9 rounded-md border border-slate-700/80 bg-slate-900/70 text-slate-100 hover:bg-slate-800"
              >
                <RotateCcw size={14} /> Refresh
              </Button>
            </div>
          </div>
          {notice && (
            <div role="status" className="toast">
              <CheckCircle2 size={16} />
              {notice}
              <Button
                variant="ghost"
                size="icon"
                className="ml-1.25 h-7 w-7 text-slate-400"
                onClick={() => setNotice("")}
                aria-label="Dismiss message"
              >
                <X size={15} />
              </Button>
            </div>
          )}
          {persistenceError &&
            ["overview", "strategy-builder", "backtesting"].includes(page) && (
            <div role="alert" className="notice-box">
              <AlertTriangle size={17} />
              <p>{persistenceError}</p>
            </div>
          )}
          {paperTradesError &&
            ["overview", "paper-trading", "trade-history"].includes(page) && (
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
              onAnalyze={requestAiAnalysis}
              analyzingPairs={analyzingSignals}
              analysisErrors={aiAnalysisErrors}
              loading={signalsLoading}
              error={signalsError}
            />
          )}
          {page === "strategy-builder" && (
            <StrategyBuilder
              pair={savedStrategy.pair}
              setPair={(pair) =>
                setSavedStrategy((current) => ({ ...current, pair }))
              }
              strategy={strategyMode}
              maxStopAtrH1={maxStopAtrH1}
              maxStopAtrH4={maxStopAtrH4}
              setMaxStopAtrH1={(maxStopAtrH1) => {
                setBacktestRun(null);
                setSavedStrategy((current) => ({ ...current, maxStopAtrH1 }));
              }}
              setMaxStopAtrH4={(maxStopAtrH4) => {
                setBacktestRun(null);
                setSavedStrategy((current) => ({ ...current, maxStopAtrH4 }));
              }}
              setStrategy={(strategy) => {
                setBacktestRun(null);
                setSignals([]);
                setSignalsError(null);
                setSignalsLoading(true);
                setSavedStrategy((current) => ({ ...current, strategy }))
              }}
              go={go}
              paperRiskPolicy={paperRiskPolicy}
            />
          )}
          {page === "backtesting" && (
            <Backtesting
              run={backtestRun}
              setRun={setBacktestRun}
              period={period}
              setPeriod={setPeriod}
              strategyPair={savedStrategy.pair}
              strategy={strategyMode}
              maxStopAtrByTimeframe={{
                H1: maxStopAtrH1,
                H4: maxStopAtrH4,
              }}
              setStrategy={(strategy) => {
                setBacktestRun(null);
                setSignals([]);
                setSignalsError(null);
                setSignalsLoading(true);
                setSavedStrategy((current) => ({ ...current, strategy }))
              }}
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
              setSize={(size) => {
                setAutoSizePaperTrade(false);
                setTradeSize(size);
              }}
              autoSize={autoSizePaperTrade}
              onAutoSize={() => setAutoSizePaperTrade(true)}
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
        <Dialog open={Boolean(selectedSignal)} onOpenChange={(open) => !open && setSelectedSignal(null)}>
          <DialogContent aria-labelledby="signal-modal-title">
            <SignalModal
              signal={selectedSignal}
              onClose={() => setSelectedSignal(null)}
              onAccept={(actualEntry, quoteTimestamp) =>
                acceptSignal(selectedSignal, actualEntry, quoteTimestamp)
              }
              onReject={() => {
                setSignals((s) => s.filter((item) => item !== selectedSignal));
                setSelectedSignal(null);
                notify("Signal removed from your active review list.");
              }}
            />
          </DialogContent>
        </Dialog>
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
  onAccept: (actualEntry: number, quoteTimestamp: string) => void;
  onReject: () => void;
}) {
  const [actualEntryInput, setActualEntryInput] = useState("");
  const [quote, setQuote] = useState<CurrentTiingoQuote | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const refreshQuote = useCallback(async (abortSignal?: AbortSignal) => {
    setQuoteLoading(true);
    setQuoteError("");
    try {
      const response = await fetch(
        `/api/market/quote?${new URLSearchParams({ symbol: signal.pair })}`,
        { cache: "no-store", signal: abortSignal },
      );
      const payload: unknown = await response.json();
      if (!response.ok) {
        const message =
          payload &&
          typeof payload === "object" &&
          "error" in payload &&
          typeof payload.error === "string"
            ? payload.error
            : "Unable to fetch the current Tiingo quote.";
        throw new Error(message);
      }
      if (!isCurrentTiingoQuote(payload)) {
        throw new Error("Tiingo returned an invalid current quote.");
      }
      if (abortSignal?.aborted) return;
      setQuote(payload);
      setActualEntryInput(
        formatPrice(
          signal.pair,
          signal.direction === "BUY" ? payload.ask : payload.bid,
        ),
      );
    } catch (error) {
      if (!abortSignal?.aborted) {
        setQuote(null);
        setQuoteError(
          error instanceof Error
            ? error.message
            : "The current Tiingo quote is unavailable.",
        );
      }
    } finally {
      if (!abortSignal?.aborted) setQuoteLoading(false);
    }
  }, [signal.direction, signal.pair]);

  useEffect(() => {
    const controller = new AbortController();
    setQuote(null);
    setActualEntryInput("");
    void refreshQuote(controller.signal);
    return () => controller.abort();
  }, [refreshQuote, signal.signalKey]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 5_000);
    return () => window.clearInterval(timer);
  }, []);

  const actualEntry = Number(actualEntryInput);
  const quoteIsFresh = quote?.fresh === true &&
    isCurrentQuoteFresh(quote.quoteTimestamp, nowMs);
  const entryWindowValid = signal.validFrom != null &&
    signal.validUntil != null &&
    nowMs >= Date.parse(signal.validFrom) &&
    nowMs < Date.parse(signal.validUntil);
  const planInvalidated = ["MISSED", "INVALIDATED", "EXPIRED"].includes(
    signal.entryStatus ?? "",
  );
  const entryValidation = signal.direction === "WAIT"
    ? null
    : validateActualEntryPrice({
        direction: signal.direction,
        actualEntry,
        entryMin: signal.entryMin ?? Number.NaN,
        entryMax: signal.entryMax ?? Number.NaN,
        stopLoss: signal.stop,
        takeProfit: signal.target,
      });
  const canLoadPaperOrder =
    signal.direction !== "WAIT" &&
    signal.dataFreshness?.status === "FRESH" &&
    quoteIsFresh &&
    entryWindowValid &&
    !planInvalidated &&
    entryValidation?.valid === true;

  return (
    <div className="space-y-4">
      <div className="modal-header">
        <div>
          <span className={cx("direction-pill", signal.direction.toLowerCase())}>
            {signal.direction === "WAIT" ? "WAIT" : `${signal.direction} SETUP`}
          </span>
          <h2 id="signal-modal-title">
            {signal.pair} <span>{signal.timeframe}</span>
          </h2>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 rounded-md border border-slate-700/80 bg-slate-900/60 text-slate-300 hover:bg-slate-800 hover:text-white"
          aria-label="Close signal details"
          onClick={onClose}
        >
          <X size={18} />
        </Button>
      </div>
      <div className="score-row">
        <span className={`confidence-badge ${signal.ruleGrade.toLowerCase()}`}>
          Setup grade {signal.ruleGrade} · not outcome-validated
        </span>
        <span className="muted tiny">RSI {signal.rsi14.toFixed(1)}</span>
      </div>
      <p className="modal-note">{signal.note}</p>
      <div className="modal-stage-grid">
        <div><span>Daily trend</span><strong>{signal.dailyTrend}</strong></div>
        <div><span>{signal.strategyName === "Trend Trading" ? "Momentum" : "Pullback"}</span><strong>{signal.pullbackDetected}</strong></div>
        <div><span>Entry confirmation</span><strong>{signal.entryConfirmation}</strong></div>
        <div><span>Risk validation</span><strong>{signal.riskValidation}</strong></div>
      </div>
      <div className="modal-facts">
        <div>
          <span>Final decision</span>
          <strong>{signal.finalDecision}</strong>
        </div>
        <div>
          <span>EMA20 / EMA50</span>
          <strong>{signal.ema20.toFixed(5)} / {signal.ema50.toFixed(5)}</strong>
        </div>
        <div>
          <span>Price / ATR (14)</span>
          <strong>{signal.price.toFixed(5)} / {signal.atr14.toFixed(5)}</strong>
        </div>
        {signal.strategyName === "Trend Trading" && (
          <div>
            <span>Stochastic K / D</span>
            <strong>
              {signal.stochasticK == null || signal.stochasticD == null
                ? "Unavailable"
                : `${signal.stochasticK.toFixed(1)} / ${signal.stochasticD.toFixed(1)}`}
            </strong>
          </div>
        )}
      </div>
      <div className="modal-facts">
        <div>
          <span>Trend / direction analysis</span>
          <strong>D1 · Daily candles</strong>
        </div>
        <div>
          <span>Entry setup / confirmation</span>
          <strong>{signal.timeframe} · Intraday candles</strong>
        </div>
        <div>
          <span>Take-profit structure</span>
          <strong>{signal.strategyName === "Trend Trading" ? "2R · Confirmed opposite signal exit" : "D1 · Daily swing levels"}</strong>
        </div>
        <div>
          <span>Analysis confirmed · WAT</span>
          <strong>{formatNigeriaTime(signal.time)}</strong>
        </div>
        <div>
          <span>Plan status</span>
          <strong>
            {signal.direction === "WAIT"
              ? signal.dailyTrend !== "Neutral" && signal.pullbackDetected === "Not detected"
                ? `${signal.dailyTrend} bias · awaiting ${signal.strategyName === "Trend Trading" ? "momentum" : "pullback"}`
                : "Awaiting qualified setup"
              : signal.entryStatus === "READY"
                ? "Entry zone ready"
                : signal.entryStatus === "MONITORING"
                  ? "Monitoring for entry"
                  : signal.entryStatus === "STALE"
                    ? "Monitoring data stale · not confirmed"
                  : signal.entryStatus === "MISSED"
                    ? "Entry missed · do not chase"
                    : signal.entryStatus === "INVALIDATED"
                      ? "Invalidated"
                      : signal.entryStatus === "EXPIRED"
                        ? "Expired"
                        : "Upcoming"}
          </strong>
        </div>
        {signal.validFrom && signal.validUntil && (
          <div>
            <span>Plan valid · WAT</span>
            <strong>{formatNigeriaTime(signal.validFrom)}–{formatNigeriaTime(signal.validUntil)}</strong>
          </div>
        )}
      </div>
      <div className="modal-facts">
        {signal.dataFreshness?.status === "STALE" && (
          <div className="modal-fact-warning">
            <span>STRATEGY DATA STALE — NO NEW TRADE</span>
          </div>
        )}
        <div>
          <span>Entry zone · {signal.timeframe}</span>
          <strong>
            {signal.dataFreshness?.status === "STALE"
              ? "—"
              : signal.entryStatus === "READY" && signal.monitorPrice != null
              ? formatPrice(signal.pair, signal.monitorPrice)
              : formatPrice(signal.pair, signal.entry)}
          </strong>
        </div>
        {signal.dataFreshness?.status !== "STALE" &&
          signal.entryMin != null &&
          signal.entryMax != null && (
          <div>
            <span>Planned entry range</span>
            <strong>{formatPrice(signal.pair, signal.entryMin)}–{formatPrice(signal.pair, signal.entryMax)}</strong>
          </div>
        )}
        <div>
          <span>{signal.dataFreshness?.status === "STALE" ? "Stop loss" : `Stop loss · ${(
            Math.abs(signal.entry - signal.stop) /
            (signal.pair.endsWith("JPY") ? 0.01 : 0.0001)
          ).toFixed(1)} pips`}</span>
          <strong>{signal.dataFreshness?.status === "STALE" || signal.direction === "WAIT" ? "—" : formatPrice(signal.pair, signal.stop)}</strong>
        </div>
        <div>
          <span>Take profit</span>
          <strong>{signal.dataFreshness?.status === "STALE" || signal.direction === "WAIT" ? "—" : formatPrice(signal.pair, signal.target)}</strong>
        </div>
        <div>
          <span>TP basis · reward:risk</span>
          <strong>
            {signal.direction === "WAIT"
              ? "No valid target"
              : `${signal.targetBasis ?? "Strategy target"} · ${signal.rr}`}
          </strong>
        </div>
      </div>
      {signal.direction !== "WAIT" && (
        <div className="space-y-2 rounded-md border border-slate-700 bg-slate-900/70 p-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <span className="field-label">CURRENT TIINGO FX QUOTE</span>
              {quote ? (
                <p className="micro-disclaimer" role="status">
                  {quoteIsFresh ? "Fresh" : "Unavailable or stale"} · Bid{" "}
                  {formatPrice(signal.pair, quote.bid)} / Ask{" "}
                  {formatPrice(signal.pair, quote.ask)} ·{" "}
                  {new Date(quote.quoteTimestamp).toLocaleTimeString()}
                </p>
              ) : (
                <p className="micro-disclaimer" role="status">
                  {quoteLoading ? "Fetching current quote…" : quoteError || "No current quote available."}
                </p>
              )}
            </div>
            <Button
              type="button"
              variant="secondary"
              disabled={quoteLoading}
              onClick={() => void refreshQuote()}
            >
              {quoteLoading ? "Refreshing…" : "Refresh quote"}
            </Button>
          </div>
          {quoteError && (
            <p className="micro-disclaimer red" role="alert">{quoteError}</p>
          )}
          <label className="field-label" htmlFor="actual-mt5-entry">
            MANUAL ENTRY PRICE (METATRADER)
          </label>
          <Input
            id="actual-mt5-entry"
            type="number"
            min="0"
            step={signal.pair.endsWith("JPY") ? "0.001" : "0.00001"}
            placeholder={
              quote
                ? formatPrice(signal.pair, signal.direction === "BUY" ? quote.ask : quote.bid)
                : formatPrice(signal.pair, signal.entry)
            }
            value={actualEntryInput}
            onChange={(event) => setActualEntryInput(event.target.value)}
            aria-describedby="actual-entry-help actual-entry-validation"
          />
          <p id="actual-entry-help" className="micro-disclaimer">
            The field starts at Tiingo&apos;s ask for BUY or bid for SELL. Verify the live price in MetaTrader and edit it if it differs. TradeMind checks that price against the setup zone, stop, target, and 1.5R minimum; it does not place a broker order.
          </p>
          {actualEntryInput && (
            <p
              id="actual-entry-validation"
              className={`micro-disclaimer ${entryValidation?.valid ? "green" : "red"}`}
              role="status"
            >
              {entryValidation?.reason}
              {entryValidation?.valid && entryValidation.rewardRisk != null
                ? ` Current reward-to-risk: 1:${entryValidation.rewardRisk.toFixed(2)}.`
                : ""}
            </p>
          )}
        </div>
      )}
      <p className="micro-disclaimer">
        {signal.dataFreshness?.status === "STALE"
          ? "Daily or entry-timeframe strategy data is stale. Refresh it before validating the setup."
          : `A BUY or SELL shows a directional setup from Daily and ${signal.timeframe} data, not an automatic entry. The plan is valid for the next ${signal.timeframe === "H4" ? "four hours" : "hour"} (WAT). Fresh 15-minute data can monitor the entry zone; if that feed is stale, monitoring is unavailable, but the plan remains visible. Loading a paper order still requires a current Tiingo quote, an entry price inside the planned zone, and at least 1.5R at that price. Verify the quote in MetaTrader. If the plan expires or has been invalidated, do not use it.`}
      </p>
      <div className="ai-explanation">
        <div className="ai-explanation-title">
          <BrainCircuit size={14} /> {signal.aiAnalysis ? "OPENAI INDEPENDENT REVIEW" : "AI REVIEW NOT REQUESTED"}
        </div>
        <p>{signal.aiAnalysis?.summary ?? "AI does not run automatically. Use the AI Analysis button on this signal card to request a candle review."}</p>
        {signal.aiAnalysis && (
          <>
            <div className="score-row">
              <span className="confidence-badge a">{signal.aiAnalysis.verdict}</span>
              <span className="muted tiny">
                Explanation only · outcomes are logged to measure this verdict against rule results
              </span>
            </div>
          </>
        )}
      </div>
      <div className="rationale-list">
        {signal.rationale.map((reason) => (
          <div key={reason} className="rationale-item">
            <span className="dot" />
            <span>{reason}</span>
          </div>
        ))}
      </div>
      {signal.aiAnalysis?.reasons && signal.aiAnalysis.reasons.length > 0 && (
        <div className="rationale-list">
          <strong className="muted tiny">MODEL REVIEW REASONS</strong>
          {signal.aiAnalysis.reasons.map((reason) => (
            <div key={reason} className="rationale-item">
              <span className="dot" />
              <span>{reason}</span>
            </div>
          ))}
        </div>
      )}
      {signal.aiAnalysis?.riskFlags && signal.aiAnalysis.riskFlags.length > 0 && (
        <div className="notice-box">
          <AlertTriangle size={17} />
          <p>
            <strong>AI risk flags</strong>
            <br />
            {signal.aiAnalysis.riskFlags.join(" ")}
          </p>
        </div>
      )}
      {"aiDisagreement" in signal && Boolean(signal.aiDisagreement) && (
        <div className="notice-box" style={{ borderColor: "#8a653d" }}>
          <AlertTriangle size={17} />
          <p>
            <strong>AI disagreement</strong>
            <br />
            The strategy engine and the AI review are not aligned. Treat the setup as monitor-only until the setup confirms.
          </p>
        </div>
      )}
      <div className="notice-box">
        <AlertTriangle size={17} />
        <p>
          This rule-based candidate is computed from historical candles, not a
          forecast or verified probability. Review risk and data freshness.
        </p>
      </div>
      <div className="modal-actions">
        <Button variant="secondary" className="w-full sm:w-auto" onClick={onReject}>
          Reject
        </Button>
        <Button
          variant="default"
          className="w-full bg-cyan-300 text-slate-950 hover:bg-cyan-200 sm:w-auto"
          disabled={!canLoadPaperOrder}
          onClick={() => {
            if (quote) onAccept(actualEntry, quote.quoteTimestamp);
          }}
        >
          {signal.direction === "WAIT"
            ? "Await setup"
            : signal.dataFreshness?.status !== "FRESH"
              ? "Strategy data stale"
              : !entryWindowValid || signal.entryStatus === "EXPIRED"
                ? "Plan not in active window"
                : signal.entryStatus === "MISSED" || signal.entryStatus === "INVALIDATED"
                  ? "Setup invalidated"
                  : quoteLoading
                    ? "Loading Tiingo quote"
                    : !quoteIsFresh
                      ? "Refresh current quote"
                      : !entryValidation?.valid
                        ? "Review entry price"
                        : "Validate quote & load paper order"}{" "}
          <ChevronRight size={15} />
        </Button>
      </div>
    </div>
  );
}
