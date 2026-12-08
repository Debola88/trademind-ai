import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StrategyBuilder, isBuildable } from "../apps/web/src/components/builder/strategy-builder.tsx";
import { ReportView } from "../apps/web/src/components/tester/report-view.tsx";
import { TesterPage } from "../apps/web/src/components/pages/tester-page.tsx";
import { buildReport } from "../packages/shared/src/backtest/report.mjs";
import { STRATEGY_PRESETS } from "../packages/shared/src/strategy-dsl/presets.mjs";
import { newStrategy } from "../apps/web/src/lib/builder/definition.ts";

const render = (definition) =>
  renderToStaticMarkup(createElement(StrategyBuilder, { definition, onChange: () => {} }));

test("the builder renders every preset and the blank strategy", () => {
  for (const definition of [...STRATEGY_PRESETS.map((preset) => preset.definition), newStrategy()]) {
    assert.equal(isBuildable(definition), true);
    const html = render(definition);
    for (const heading of ["Basics", "Indicators", "Entry rules", "Stop and target", "Exits", "Filters", "Risk", "In plain English"]) {
      assert.ok(html.includes(heading), `${definition.meta.name}: missing ${heading}`);
    }
    for (const name of Object.keys(definition.series)) {
      assert.ok(html.includes(`value="${name}"`), `${definition.meta.name}: indicator ${name} not shown`);
    }
  }
});

test("the builder shows the rules of a preset in plain English", () => {
  const swing = STRATEGY_PRESETS.find((preset) => preset.id === "ema-breakout-swing").definition;
  const html = render(swing);
  assert.ok(html.includes("Looks for entries on the 1-hour chart."));
  assert.ok(html.includes("Buy at the close of a candle where close crosses above ema50"));
});

test("the builder tolerates every stop and target type", () => {
  const base = newStrategy();
  const stops = [
    { type: "atr", multiple: 1.5, period: 14 },
    { type: "pips", pips: 20 },
    { type: "signalCandle" },
    { type: "swing", bufferAtr: 0.25 },
  ];
  const targets = [{ type: "rr", r: 2 }, { type: "atr", multiple: 3 }, { type: "level" }, { type: "none" }];
  for (const stop of stops) for (const target of targets) {
    assert.doesNotThrow(() => render({ ...base, stop, target }), `${stop.type}/${target.type}`);
  }
});

test("a definition missing core parts is not buildable", () => {
  assert.equal(isBuildable(null), false);
  assert.equal(isBuildable({}), false);
  assert.equal(isBuildable({ ...newStrategy(), stop: undefined }), false);
  assert.equal(isBuildable({ ...newStrategy(), series: [] }), false);
});

test("the tester page renders presets, the builder and the run controls", () => {
  const html = renderToStaticMarkup(createElement(TesterPage));
  assert.ok(html.includes("Strategy Tester"));
  assert.ok(html.includes("Start blank"));
  for (const preset of STRATEGY_PRESETS) assert.ok(html.includes(preset.name), preset.name);
  assert.ok(html.includes("Run test"));
  assert.ok(html.includes("The strategy is valid."));
  assert.ok(html.includes("Entry rules"));
});

test("the report view renders results and handles an empty result", () => {
  const trade = (entryTime, netR) => ({
    symbol: "EUR/USD", direction: "BUY", entryTime, exitTime: entryTime,
    exitReason: netR > 0 ? "Target" : "Stop", netR, setting: null, closedInWindow: true,
  });
  const results = [{
    symbol: "EUR/USD",
    folds: [{}],
    sensitivity: [{ value: null, trades: [] }],
    outOfSampleTrades: [trade("2026-01-05T08:00:00.000Z", 2), trade("2026-01-06T09:00:00.000Z", -1), trade("2026-01-07T13:00:00.000Z", -1)],
  }];
  const html = renderToStaticMarkup(createElement(ReportView, { report: buildReport(results), results }));
  for (const text of ["Go-live gate: not passed", "Trades tested", "By pair", "How trades ended", "Past results, not a prediction"]) {
    assert.ok(html.includes(text), text);
  }
  const empty = [{ symbol: "EUR/USD", folds: [], sensitivity: [], outOfSampleTrades: [] }];
  const emptyHtml = renderToStaticMarkup(createElement(ReportView, { report: buildReport(empty), results: empty }));
  assert.ok(emptyHtml.includes("No trades"));
});
