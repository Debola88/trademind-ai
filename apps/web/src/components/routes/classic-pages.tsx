"use client";

// The older pages take their data as props. These wrappers read it from the
// layout's shared data (components/shell/app-data.tsx) so each route's
// page.tsx stays a one-line server file.

import { Backtesting } from "@/components/pages/backtesting-page";
import { MarketAnalysis } from "@/components/pages/market-analysis-page";
import { Dashboard } from "@/components/pages/overview-page";
import { PaperTrading } from "@/components/pages/paper-trading-page";
import { SettingsPage } from "@/components/pages/settings-page";
import { SignalsPage } from "@/components/pages/signals-page";
import { StrategyBuilder } from "@/components/pages/strategy-builder-page";
import { TradeHistory } from "@/components/pages/trade-history-page";
import { useAppData } from "@/components/shell/app-data";
import { UserSignalsPanel } from "@/components/strategies/user-signals-panel";
import { FocusSwitcher } from "@/components/strategy-focus/focus-switcher";
import { FocusedOverview, FocusedSignals } from "@/components/strategy-focus/focused-views";
import { FocusedAnalysis } from "@/components/strategy-focus/strategy-analysis";
import { GettingStarted } from "@/components/strategy-focus/getting-started";
import { SetupChecklist } from "@/components/strategy-focus/setup-checklist";
import { StrategyHealthCard } from "@/components/strategies/strategy-health-card";

/** The strategy in focus: one of the user's running strategies, or the official one. */
export function OverviewRoute() {
  const { go, chart, signals, setSelectedSignal, paper, official, strategyFocus } = useAppData();
  const focus = strategyFocus.focus;
  if (focus?.kind === "deployment") {
    return (
      <div className="dashboard-stack">
        <FocusSwitcher />
        <FocusedOverview deployment={focus.deployment} />
      </div>
    );
  }
  // The CorraTrade reference view. Nothing running yet: the steps to get there
  // come first. With strategies running, their health and latest signals sit
  // under the reference's open paper positions, at the end of the page.
  const running = strategyFocus.running.length > 0;
  return (
    <div className="dashboard-stack">
      <FocusSwitcher hint={running} />
      {!running && <GettingStarted />}
      <SetupChecklist />
      <Dashboard
        go={go}
        timeframe={chart.timeframe}
        setTimeframe={chart.setTimeframe}
        pair={chart.pair}
        setPair={chart.setPair}
        signals={signals.signals}
        setSelectedSignal={setSelectedSignal}
        positions={paper.openPositions}
        backtestRun={official.backtestRun}
      />
      {running && <StrategyHealthCard />}
      {running && <UserSignalsPanel />}
    </div>
  );
}

export function MarketAnalysisRoute() {
  const { chart, signals, strategyFocus } = useAppData();
  const focus = strategyFocus.focus;
  if (focus?.kind === "deployment") {
    return (
      <div className="dashboard-stack">
        <FocusSwitcher />
        <FocusedAnalysis deployment={focus.deployment} />
      </div>
    );
  }
  return (
    <div className="dashboard-stack">
      <FocusSwitcher />
      <MarketAnalysis
        markets={signals.signals.map((item) => item.pair)}
      pair={chart.pair}
      setPair={chart.setPair}
      timeframe={chart.timeframe}
      setTimeframe={chart.setTimeframe}
      signal={signals.signals.find((item) => item.pair === chart.pair)}
      />
    </div>
  );
}

export function SignalsRoute() {
  const { filteredSignals, signalList, setSelectedSignal, requestAiAnalysis, signals, strategyFocus } = useAppData();
  const focus = strategyFocus.focus;
  if (focus?.kind === "deployment") {
    return (
      <div className="dashboard-stack">
        <FocusSwitcher />
        <FocusedSignals deployment={focus.deployment} />
      </div>
    );
  }
  return (
    <>
      <FocusSwitcher />
      {strategyFocus.running.length > 0 && <UserSignalsPanel />}
      <SignalsPage
        signals={filteredSignals}
        filter={signalList.filter}
        setFilter={signalList.setFilter}
        search={signalList.search}
        setSearch={signalList.setSearch}
        onSelect={setSelectedSignal}
        onAnalyze={requestAiAnalysis}
        analyzingPairs={signals.analyzing}
        analysisErrors={signals.analysisErrors}
        loading={signals.loading}
        error={signals.error}
      />
    </>
  );
}

export function StrategyBuilderRoute() {
  const { official, switchOfficialStrategy, go, paper } = useAppData();
  return (
    <StrategyBuilder
      pair={official.settings.pair}
      setPair={(pair) => official.setSettings((current) => ({ ...current, pair }))}
      strategy={official.strategyMode}
      maxStopAtrH1={official.maxStopAtrH1}
      maxStopAtrH4={official.maxStopAtrH4}
      setMaxStopAtrH1={(maxStopAtrH1) => {
        official.setBacktestRun(null);
        official.setSettings((current) => ({ ...current, maxStopAtrH1 }));
      }}
      setMaxStopAtrH4={(maxStopAtrH4) => {
        official.setBacktestRun(null);
        official.setSettings((current) => ({ ...current, maxStopAtrH4 }));
      }}
      setStrategy={switchOfficialStrategy}
      go={go}
      paperRiskPolicy={paper.riskPolicy}
    />
  );
}

export function BacktestingRoute() {
  const { official, switchOfficialStrategy, backtest } = useAppData();
  return (
    <Backtesting
      run={official.backtestRun}
      setRun={official.setBacktestRun}
      period={backtest.period}
      setPeriod={backtest.setPeriod}
      strategyPair={official.settings.pair}
      strategy={official.strategyMode}
      maxStopAtrByTimeframe={{ H1: official.maxStopAtrH1, H4: official.maxStopAtrH4 }}
      setStrategy={switchOfficialStrategy}
    />
  );
}

export function PaperTradingRoute() {
  const { paper } = useAppData();
  const { form } = paper;
  return (
    <PaperTrading
      positions={paper.openPositions}
      side={form.side}
      setSide={form.setSide}
      pair={form.pair}
      setPair={form.setPair}
      size={form.size}
      setSize={(size) => {
        form.setAutoSize(false);
        form.setSize(size);
      }}
      autoSize={form.autoSize}
      onAutoSize={() => form.setAutoSize(true)}
      entry={form.entry}
      setEntry={form.setEntry}
      stop={form.stop}
      setStop={form.setStop}
      target={form.target}
      setTarget={form.setTarget}
      riskPolicy={paper.riskPolicy}
      onPlace={paper.place}
      onClose={(id) => void paper.update(id, "close")}
      onJournal={(id, text) => void paper.update(id, "journal", text)}
    />
  );
}

export function TradeHistoryRoute() {
  const { paper } = useAppData();
  return <TradeHistory positions={paper.positions} onJournal={(id, text) => void paper.update(id, "journal", text)} />;
}

export function SettingsRoute() {
  const { account } = useAppData();
  return <SettingsPage accountEmail={account.email} />;
}
