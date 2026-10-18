"use client";

import { ShieldCheck, Save, BrainCircuit, FlaskConical } from "lucide-react";
import { PanelTitle, cx } from "./shared";
import type { PageId, Signal } from "@/lib/trademind-types";
import type { CSSProperties } from "react";

export function StrategyBuilder({
  name,
  setName,
  rules,
  setRules,
  pair,
  setPair,
  go,
  notify,
}: {
  name: string;
  setName: (v: string) => void;
  rules: boolean[];
  setRules: (v: boolean[] | ((current: boolean[]) => boolean[])) => void;
  pair: string;
  setPair: (v: string) => void;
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
      description: "Define directional bias and the allowed trading window",
      items: [
        [
          "EMA20 / EMA50 trend alignment",
          "Take long setups above the 50-period EMA and shorts below it",
        ],
        ["London session only", "Enter between 07:00 and 11:00 London time"],
      ],
    },
    {
      title: "Price action",
      description: "Wait for price to reach a meaningful area",
      items: [
        [
          "EMA20 pullback",
          "The signal candle retraces to the 20-period EMA and closes back through it",
        ],
        [
          "Liquidity sweep",
          "Require a five-candle swing sweep and close back into the range",
        ],
      ],
    },
    {
      title: "Entry confirmation",
      description: "Require a candle to confirm the trade direction",
      items: [
        ["Directional candle confirmation", "Signal candle closes in the trade direction"],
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
              subtitle="Rules are persisted in this browser and shared with backtests"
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
                <select
                  className="input-control"
                  value={pair}
                  onChange={(event) => setPair(event.target.value)}
                >
                  <option>EUR/USD</option>
                  <option>GBP/USD</option>
                  <option>USD/JPY</option>
                  <option>AUD/USD</option>
                </select>
              </div>
              <div>
                <label className="field-label">PRIMARY TIMEFRAME</label>
                <input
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
              <span>Risk per trade</span>
              <strong>1.0%</strong>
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
            <button
              className="button primary-button full-width"
              onClick={() => {
                notify("Strategy saved in this browser.");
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
