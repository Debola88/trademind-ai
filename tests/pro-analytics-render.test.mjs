import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { encodeTradeLog } from "../packages/shared/src/prop/simulate.mjs";
import { executionQuality } from "../packages/shared/src/execution/quality.mjs";
import { getProPreset as getPreset } from "../packages/shared/src/strategy-dsl/pro-presets.mjs";
import { PortfolioLabView } from "../apps/web/src/components/portfolio/portfolio-lab-page.tsx";
import { ExecutionQualityView } from "../apps/web/src/components/execution/execution-quality-page.tsx";
import { StabilityMap } from "../apps/web/src/components/tester/stability-map.tsx";

/** Text a broken number or missing value would show. */
const BROKEN = /NaN|undefined|Infinity|\[object Object\]/;
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

/** About two years of daily trades with a modest edge, as a test would keep them. */
function tradeLog(seed, count = 160) {
  let state = seed;
  const random = () => ((state = (state * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const start = Date.parse("2024-01-08T00:00:00Z");
  const trades = [];
  for (let i = 0; i < count; i += 1) {
    const entry = start + i * 4.5 * 86_400_000 + Math.floor(random() * 3) * 86_400_000;
    trades.push({ entryTime: new Date(entry).toISOString(), exitTime: new Date(entry + (1 + Math.floor(random() * 4)) * 86_400_000).toISOString(), netR: random() < 0.68 ? 0.25 + random() * 0.4 : -1 });
  }
  return encodeTradeLog(trades);
}

const strategy = (id, name, log, extra = {}) => ({
  strategyId: id, name, entryTimeframe: "D1", testedAt: "2026-12-11T10:00:00Z", gatePassed: true, current: true,
  runs: [{ runId: `r-${id}`, pairs: ["US500", "NAS100"], testedAt: "2026-12-11T10:00:00Z", tradeCount: 160, tradeLog: log }],
  ...extra,
});

test("Portfolio Lab renders every section from real-looking tests, with no broken values", () => {
  const html = renderToStaticMarkup(createElement(PortfolioLabView, {
    strategies: [
      strategy("a", "RSI(2) index pullback", tradeLog(7)),
      strategy("b", "IBS classic", tradeLog(11)),
      strategy("c", "Old breakout", null, { runs: [{ runId: "r-c", pairs: ["USD/CAD"], testedAt: "2026-12-04T10:00:00Z", tradeCount: 79, tradeLog: null }], current: false }),
    ],
  }));
  const words = text(html);
  for (const section of ["Strategies in the portfolio", "Account settings", "The account", "Month by month", "Losses that came together", "Each strategy", "Do they move together?", "How much to risk per trade", "Prop challenge"]) {
    assert.ok(words.includes(section), `missing section: ${section}`);
  }
  assert.ok(words.includes("Test it now"), "the untestable strategy links to the tester");
  assert.ok(words.includes("kept no trade list"));
  assert.doesNotMatch(words, BROKEN);
});

test("Portfolio Lab: nothing tested yet, and nothing usable, both say what to do", () => {
  assert.match(text(renderToStaticMarkup(createElement(PortfolioLabView, { strategies: [] }))), /No tested strategies yet/);
  const unusable = text(renderToStaticMarkup(createElement(PortfolioLabView, { strategies: [strategy("c", "Old", null)] })));
  assert.match(unusable, /Tick at least one strategy/);
  assert.doesNotMatch(unusable, BROKEN);
});

test("Execution report renders accounts, markets and hours with no broken values; empty and few-fills states too", () => {
  const fills = [];
  for (let i = 0; i < 14; i += 1) {
    fills.push({ connectionId: "c1", account: "OANDA · Primary", symbol: i % 2 ? "EUR/USD" : "USD/CAD", direction: i % 3 ? "BUY" : "SELL", plannedEntry: 1.1, fillPrice: 1.1 + (i % 4) * 0.00001, stopLoss: i % 3 ? 1.09 : 1.11, fillSeconds: 0.08, filledAt: `2026-12-${String(1 + (i % 9)).padStart(2, "0")}T0${i % 6}:03:00Z` });
  }
  const report = executionQuality({ fills, outcomes: [{ connectionId: "c1", account: "OANDA · Primary", state: "closed", count: 14 }] });
  const words = text(renderToStaticMarkup(createElement(ExecutionQualityView, { report })));
  for (const section of ["All your fills", "By broker account", "By market", "By hour (UTC)", "OANDA · Primary", "EUR/USD"]) assert.ok(words.includes(section), `missing: ${section}`);
  assert.doesNotMatch(words, BROKEN);

  const empty = text(renderToStaticMarkup(createElement(ExecutionQualityView, { report: executionQuality({ fills: [], outcomes: [] }) })));
  assert.match(empty, /No filled broker orders yet/);
  const few = text(renderToStaticMarkup(createElement(ExecutionQualityView, { report: executionQuality({ fills: fills.slice(0, 3), outcomes: [] }) })));
  assert.match(few, /too few to judge/);
});

test("Stability map: locked for Free, ready for Pro with the strategy's own settings listed", () => {
  const source = { definition: getPreset("rsi2-index-pullback").definition, pairs: ["US500"], testDays: 60, strategyId: null };
  assert.match(text(renderToStaticMarkup(createElement(StabilityMap, { source, allowed: false }))), /Part of Pro/);
  const ready = text(renderToStaticMarkup(createElement(StabilityMap, { source, allowed: true })));
  assert.match(ready, /Draw the map/);
  assert.match(ready, /Tries 5, 7\.5, 10, 12\.5, 15 across/, "the default settings are chosen on the first draw");
  assert.match(ready, /RSI 2 below/);
  assert.doesNotMatch(ready, BROKEN);
});
