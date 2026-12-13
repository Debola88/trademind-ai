import assert from "node:assert/strict";
import test from "node:test";
import {
  buildReportNarrative,
  createStrategyReportPdf,
  strategyReportPdfFilename,
} from "../apps/web/src/lib/tester/export-report.ts";

const summary = (overrides = {}) => ({
  trades: 12,
  avgR: 0.25,
  stdR: 1,
  ciLowR: -0.15,
  ciHighR: 0.65,
  winRatePct: 58.3,
  profitFactor: 1.4,
  totalR: 3,
  ...overrides,
});

const report = (overrides = {}) => ({
  tradeCount: 24,
  foldCount: 4,
  openAtWindowEnd: 1,
  pooled: summary({ trades: 24, avgR: 0.1, totalR: 2.4 }),
  gate: { passed: false, checks: [] },
  monteCarlo: null,
  byPair: [],
  byExitReason: [],
  bySession: [],
  byMonth: [
    { key: "2026-10", summary: summary({ trades: 12, totalR: -1.2, avgR: -0.1 }) },
    { key: "2026-11", summary: summary({ trades: 9 }) },
  ],
  byDirection: [],
  sensitivity: [],
  ...overrides,
});

test("monthly narrative explains the current and latest month in plain language", () => {
  const paragraphs = buildReportNarrative(report(), new Date("2026-11-22T12:00:00.000Z"));
  const text = paragraphs.join(" ");

  assert.match(text, /One R is the amount put at risk on one trade/);
  assert.match(text, /This calendar month \(November 2026\) is also the latest month in the tested data/);
  assert.match(text, /had 9 trades/);
  assert.match(text, /small trade sample/);
  assert.match(text, /does not guarantee that future results/);
});

test("monthly narrative says when the report has no current-month data", () => {
  const historical = report({
    byMonth: [{ key: "2026-10", summary: summary({ trades: 12, totalR: -1.2, avgR: -0.1 }) }],
  });
  const text = buildReportNarrative(historical, new Date("2026-11-22T12:00:00.000Z")).join(" ");

  assert.match(text, /no trades dated in the current calendar month \(November 2026\)/);
  assert.match(text, /latest month with reported trades is October 2026/);
  assert.match(text, /cannot show this month's performance/);
});

test("monthly narrative does not draw conclusions when there are no trades", () => {
  const empty = report({
    tradeCount: 0,
    foldCount: 0,
    pooled: summary({ trades: 0, avgR: null, totalR: 0, winRatePct: null, profitFactor: null }),
    byMonth: [],
  });
  const text = buildReportNarrative(empty, new Date("2026-11-22T12:00:00.000Z")).join(" ");

  assert.match(text, /not enough trade data to judge/);
  assert.match(text, /no month-by-month trade results to analyse/);
});

test("PDF generator creates a complete multi-page file with a safe download name", () => {
  const document = createStrategyReportPdf(
    report(),
    {
      strategyName: "Example Strategy",
      entryTimeframe: "H1",
      pairs: ["EUR/USD"],
      testDays: 60,
      createdAt: "2026-11-20T12:00:00.000Z",
      strategyRules: ["Buy when price crosses above its moving average."],
    },
    [
      { trade: 1, time: "2026-10-01", total: 0.5 },
      { trade: 2, time: "2026-11-01", total: 1.25 },
    ],
  );
  const pdf = document.output("arraybuffer");

  assert.match(strategyReportPdfFilename("Example Strategy", "2026-11-20T12:00:00.000Z"), /^corratrade-strategy-test-example-strategy-2026-11-20\.pdf$/);
  assert.ok(document.getNumberOfPages() > 1);
  assert.equal(new TextDecoder().decode(new Uint8Array(pdf).slice(0, 5)), "%PDF-");
  // The brand on every page footer and in the document properties; the old name nowhere.
  const text = new TextDecoder("latin1").decode(new Uint8Array(pdf));
  assert.match(text, /CorraTrade \| Strategy Tester/);
  assert.match(text, /\/Author \(CorraTrade\)/);
  assert.doesNotMatch(text, /TradeMind/i);
});
