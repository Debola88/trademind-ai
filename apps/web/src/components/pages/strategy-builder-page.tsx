"use client";

import { ShieldCheck, Save, BrainCircuit, FlaskConical } from "lucide-react";
import { PanelTitle } from "./shared";
import type { PageId, PaperRiskPolicy } from "@trademind/shared/trademind-types";
import { londonMomentumRuleDefinitions } from "@trademind/shared/london-momentum-rules";
import type { CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

export function StrategyBuilder({
  name,
  setName,
  rules,
  setRules,
  pair,
  setPair,
  go,
  notify,
  paperRiskPolicy,
}: {
  name: string;
  setName: (v: string) => void;
  rules: boolean[];
  setRules: (v: boolean[] | ((current: boolean[]) => boolean[])) => void;
  pair: string;
  setPair: (v: string) => void;
  go: (p: PageId) => void;
  notify: (v: string) => void;
  paperRiskPolicy: PaperRiskPolicy | null;
}) {
  const ruleGroups: Array<{
    title: string;
    description: string;
    items: number[];
  }> = [
    {
      title: "Trend conditions",
      description: "Define directional bias and the allowed trading window",
      items: [0, 1],
    },
    {
      title: "Price action",
      description: "Wait for price to reach a meaningful area",
      items: [2, 3],
    },
    {
      title: "Entry confirmation",
      description: "Require a candle to confirm the trade direction",
      items: [4],
    },
  ];
  const passed = rules.filter(Boolean).length;
  return (
    <div className="dashboard-stack">
      <div className="strategy-layout">
        <div className="dashboard-stack">
          <section className="panel">
            <PanelTitle
              title="Strategy configuration"
              subtitle="Rules are persisted in this browser and shared with backtests"
            />
            <label className="field-label">STRATEGY NAME</label>
            <Input
              className="input-control full-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <div className="two-field-grid">
              <div>
                <label className="field-label">PRIMARY PAIR</label>
                <Select
                  value={pair}
                  onValueChange={setPair}
                >
                  <SelectTrigger className="input-control">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="EUR/USD">EUR/USD</SelectItem>
                    <SelectItem value="GBP/USD">GBP/USD</SelectItem>
                    <SelectItem value="USD/JPY">USD/JPY</SelectItem>
                    <SelectItem value="AUD/USD">AUD/USD</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="field-label">PRIMARY TIMEFRAME</label>
                <Input
                  className="input-control"
                  value="1H"
                  readOnly
                  aria-label="Strategy timeframe"
                />
                <span className="micro-disclaimer">
                  This strategy is evaluated on 1-hour candles.
                </span>
              </div>
            </div>
          </section>
          {ruleGroups.map((group) => (
            <section className="panel" key={group.title}>
              <PanelTitle title={group.title} subtitle={group.description} />
              <div className="rule-list">
                {group.items.map((idx) => {
                  const { name: title, description: desc } =
                    londonMomentumRuleDefinitions[idx];
                  return (
                    <div className="rule-row" key={title}>
                      <div className="rule-copy">
                        <strong>{title}</strong>
                        <span>{desc}</span>
                      </div>
                      <Switch
                        checked={rules[idx]}
                        aria-label={`${rules[idx] ? "Disable" : "Enable"} rule: ${title}`}
                        onCheckedChange={() =>
                          setRules((r: boolean[]) =>
                            r.map((v, i) => (i === idx ? !v : v)),
                          )
                        }
                      />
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
                  "--progress": `${Math.round((passed / 5) * 100)}%`,
                } as CSSProperties
              }
            >
              <div>
                <strong>{passed}/5</strong>
                <small>RULES ENABLED</small>
              </div>
            </div>
            <div className="alignment-track">
              <span style={{ width: `${(passed / 5) * 100}%` }} />
            </div>
            <div className="summary-line">
              <span>Enabled rules</span>
              <strong>{passed} of 5</strong>
            </div>
            <div className="summary-line">
              <span>Max paper risk / trade</span>
              <strong>
                {paperRiskPolicy
                  ? `${paperRiskPolicy.maxRiskPercent}% · $${paperRiskPolicy.maxRiskUsd.toFixed(2)}`
                  : "Loading server policy"}
              </strong>
            </div>
            <div className="summary-line">
              <span>Target</span>
              <strong>2R</strong>
            </div>
            <div className="summary-line">
              <span>Drawdown stop</span>
              <strong className="red">Not implemented</strong>
            </div>
            <div className="summary-line">
              <span>Live execution</span>
              <strong className="red">Disabled</strong>
            </div>
            <Button
              className="button primary-button full-width h-auto px-[12px] py-[9px] text-[11px]"
              variant="default"
              onClick={() => {
                notify("Strategy saved in this browser.");
              }}
            >
              {" "}
              <Save size={14} /> Save strategy
            </Button>
            <Button
              variant="secondary"
              className="button secondary-button full-width h-auto px-[12px] py-[9px] text-[11px]"
              onClick={() => go("backtesting")}
            >
              <FlaskConical size={14} /> Backtest strategy
            </Button>
          </section>
          <div className="notice-box">
            <ShieldCheck size={17} />
            <p>
              The server rejects paper orders whose estimated stop loss exceeds
              this limit. The configured paper balance is{" "}
              {paperRiskPolicy
                ? `$${paperRiskPolicy.accountBalanceUsd.toFixed(2)}`
                : "loading"}
              . Gaps, slippage, spreads, swaps, and margin are not included.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
