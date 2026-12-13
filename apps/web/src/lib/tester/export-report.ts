import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { StrategyReport } from "@trademind/shared/backtest/report";
import type { RSummary } from "@trademind/shared/strategy-validation";
import { BRAND_NAME } from "@trademind/shared/brand";
import { formatR, type CurvePoint } from "./format";

export type ReportPdfDetails = {
  strategyName: string;
  entryTimeframe: string;
  pairs: string[];
  testDays: number | null;
  createdAt: string;
  strategyRules: string[];
};

const formatPercent = (value: number | null) => (value === null ? "n/a" : `${value.toFixed(1)}%`);

function formatProfitFactor(value: number | null) {
  if (value === null) return "n/a";
  return Number.isFinite(value) ? value.toFixed(2) : "no losses";
}

function formatRange(low: number | null, high: number | null) {
  return low === null || high === null ? "n/a" : `${formatR(low)} to ${formatR(high)}`;
}

function monthLabel(key: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(key);
  if (!match) return key;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function getSummaryMeaning(report: StrategyReport) {
  const { pooled } = report;
  if (report.tradeCount === 0 || pooled.avgR === null) {
    return "No qualifying trades were recorded in the tested windows. There is not enough trade data to judge how these rules performed.";
  }
  const averageMagnitude = `${Math.abs(pooled.avgR).toFixed(2)}R`;
  const direction =
    pooled.avgR > 0
      ? `On average, a trade gained ${averageMagnitude} relative to the amount risked, after the modelled trading costs.`
      : pooled.avgR < 0
        ? `On average, a trade lost ${averageMagnitude} relative to the amount risked, after the modelled trading costs.`
        : "The average result was approximately break-even after the modelled trading costs.";
  return `Across ${report.tradeCount} out-of-sample trades in ${report.foldCount} test windows, the strategy returned ${formatR(pooled.totalR)} in total and averaged ${formatR(pooled.avgR)} per trade. One R is the amount put at risk on one trade. ${direction}`;
}

export function buildReportNarrative(report: StrategyReport, now = new Date()) {
  const paragraphs = [getSummaryMeaning(report)];
  const { pooled } = report;
  if (report.tradeCount > 0) {
    paragraphs.push(
      `The win rate was ${formatPercent(pooled.winRatePct)}. This counts trades that closed above zero; it does not show how large the wins or losses were. The profit factor was ${formatProfitFactor(pooled.profitFactor)}: gross winning R divided by gross losing R.`,
    );
    paragraphs.push(
      `The estimated 95% range for average R per trade was ${formatRange(pooled.ciLowR, pooled.ciHighR)}. This range describes uncertainty in this sample; it does not guarantee that future results will fall inside it.`,
    );
  }

  paragraphs.push(
    report.gate.passed
      ? "The built-in screening gate passed its checks on this historical sample. Passing is a screening result, not a promise of future performance or a recommendation to trade."
      : "The built-in screening gate did not pass all of its checks on this historical sample. Treat the strategy as unproven; a failed check does not by itself explain why performance was weak.",
  );

  const currentMonth = now.toISOString().slice(0, 7);
  const months = [...report.byMonth].sort((a, b) => a.key.localeCompare(b.key));
  const latest = months.at(-1);
  if (!latest) {
    paragraphs.push("There are no month-by-month trade results to analyse because this report contains no trades.");
  } else {
    const currentMonthInReport = months.find((row) => row.key === currentMonth);
    if (!currentMonthInReport) {
      paragraphs.push(
        `This report has no trades dated in the current calendar month (${monthLabel(currentMonth)}). Its latest month with reported trades is ${monthLabel(latest.key)}. This means the report cannot show this month's performance.`,
      );
    } else if (latest.key !== currentMonth) {
      paragraphs.push(
        `This calendar month (${monthLabel(currentMonth)}) has ${currentMonthInReport.summary.trades} reported trades: ${formatR(currentMonthInReport.summary.totalR)} total and ${formatR(currentMonthInReport.summary.avgR)} average per trade, with a ${formatPercent(currentMonthInReport.summary.winRatePct)} win rate. The month may be incomplete, so treat this as a partial snapshot.`,
      );
    }

    const monthlyAverage = latest.summary.avgR;
    const overallAverage = pooled.avgR;
    const comparison =
      monthlyAverage === null || overallAverage === null
        ? ""
        : monthlyAverage > overallAverage
          ? ` Its average was ${Math.abs(monthlyAverage - overallAverage).toFixed(2)}R higher than the full-test average.`
          : monthlyAverage < overallAverage
            ? ` Its average was ${Math.abs(overallAverage - monthlyAverage).toFixed(2)}R lower than the full-test average.`
            : " Its average matched the full-test average.";
    const sampleNote = [
      latest.key === currentMonth
        ? " The current calendar month may be incomplete."
        : " A month-by-month result is a historical sample, not a forecast.",
      ...(latest.summary.trades < 10
        ? [" This month has a small trade sample, so its result is especially uncertain."]
        : []),
    ].join("");
    const monthContext =
      latest.key === currentMonth
        ? `This calendar month (${monthLabel(currentMonth)}) is also the latest month in the tested data`
        : `Latest month in the tested data: ${monthLabel(latest.key)}`;
    paragraphs.push(
      `${monthContext} and had ${latest.summary.trades} trades, ${formatR(latest.summary.totalR)} total, ${formatR(latest.summary.avgR)} average per trade, a ${formatPercent(latest.summary.winRatePct)} win rate, and a ${formatProfitFactor(latest.summary.profitFactor)} profit factor.${comparison}${sampleNote}`,
    );
  }

  return paragraphs;
}

function reportDate(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "Unknown" : parsed.toISOString().slice(0, 10);
}

function summaryRow(label: string, value: string) {
  return [label, value];
}

function breakdownRows(rows: Array<{ key: string; summary: RSummary; sharePct?: number }>, includeShare = false) {
  return rows.map((row) => [
    row.key,
    String(row.summary.trades),
    ...(includeShare ? [formatPercent(row.sharePct ?? null)] : []),
    formatR(row.summary.totalR),
    formatR(row.summary.avgR),
    formatRange(row.summary.ciLowR, row.summary.ciHighR),
    formatPercent(row.summary.winRatePct),
    formatProfitFactor(row.summary.profitFactor),
  ]);
}

function safeFilename(value: string) {
  const slug = value
    .normalize("NFKD")
    .replace(/[^\w -]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .toLowerCase();
  return slug || "strategy";
}

export function strategyReportPdfFilename(strategyName: string, createdAt: string) {
  return `${BRAND_NAME.toLowerCase()}-strategy-test-${safeFilename(strategyName)}-${reportDate(createdAt)}.pdf`;
}

export function createStrategyReportPdf(
  report: StrategyReport,
  details: ReportPdfDetails,
  curve: CurvePoint[] = [],
) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  // What PDF readers show as the document's title, author and app (jsPDF's own name otherwise).
  doc.setProperties({ title: `${details.strategyName} | ${BRAND_NAME} strategy test`, author: BRAND_NAME, creator: BRAND_NAME, subject: "Strategy test report" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const left = 14;
  const right = pageWidth - 14;
  const contentWidth = right - left;
  const bottom = pageHeight - 18;
  let y = 18;

  const ensureSpace = (height: number) => {
    if (y + height > bottom) {
      doc.addPage();
      y = 18;
    }
  };
  const heading = (text: string) => {
    ensureSpace(12);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(text, left, y);
    y += 7;
  };
  const paragraph = (text: string) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(51, 65, 85);
    const lines = doc.splitTextToSize(text, contentWidth);
    const lineHeight = 4.7;
    ensureSpace(lines.length * lineHeight + 3);
    doc.text(lines, left, y);
    y += lines.length * lineHeight + 3;
  };
  const table = (title: string, head: string[], body: string[][]) => {
    heading(title);
    if (body.length === 0) {
      paragraph("No results are available for this section.");
      return;
    }
    let tableBottom = y;
    autoTable(doc, {
      startY: y,
      head: [head],
      body,
      margin: { left, right: pageWidth - right, top: 16, bottom: 17 },
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: 7.5,
        cellPadding: 2,
        overflow: "linebreak",
        textColor: [51, 65, 85],
        lineColor: [203, 213, 225],
        lineWidth: 0.15,
      },
      headStyles: { fillColor: [15, 23, 42], textColor: [248, 250, 252], fontStyle: "bold" },
      alternateRowStyles: { fillColor: [241, 245, 249] },
      didDrawPage: (data) => {
        tableBottom = data.cursor?.y ?? y;
      },
    });
    y = tableBottom + 7;
  };

  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.setTextColor(8, 47, 73);
  doc.text("Strategy Test Report", left, y);
  y += 8;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text("Walk-forward results from historical, out-of-sample test windows", left, y);
  y += 8;

  table("Test details", ["Item", "Value"], [
    summaryRow("Strategy", details.strategyName),
    summaryRow("Entry timeframe", details.entryTimeframe),
    summaryRow("Pairs", details.pairs.join(", ") || "Not recorded"),
    summaryRow("Test window", details.testDays === null ? "Not recorded" : `${details.testDays} days per window`),
    summaryRow("Report run date (UTC)", reportDate(details.createdAt)),
    summaryRow("Out-of-sample test windows", String(report.foldCount)),
    summaryRow("Modelled costs", "0.4 pip spread, 0.2 pip slippage, USD 3.50/lot/side commission"),
  ]);

  heading("Plain-language analysis");
  for (const text of buildReportNarrative(report)) paragraph(text);

  heading("Strategy rules in plain English");
  if (details.strategyRules.length === 0) {
    paragraph("The strategy rules were not available when this report was exported.");
  } else {
    for (const rule of details.strategyRules) paragraph(`- ${rule}`);
  }

  table("Overall performance", ["Measure", "Result"], [
    summaryRow("Trades tested", String(report.tradeCount)),
    summaryRow("Total result", formatR(report.pooled.totalR)),
    summaryRow("Average result per trade", formatR(report.pooled.avgR)),
    summaryRow("95% range for average R", formatRange(report.pooled.ciLowR, report.pooled.ciHighR)),
    summaryRow("Win rate", formatPercent(report.pooled.winRatePct)),
    summaryRow("Profit factor", formatProfitFactor(report.pooled.profitFactor)),
    summaryRow("Trades open at a test-window end", String(report.openAtWindowEnd)),
  ]);

  table(
    "Built-in screening checks",
    ["Check", "Result", "Measured value"],
    report.gate.checks.map((check) => [check.label, check.passed ? "Passed" : "Not passed", check.actual]),
  );

  const months = [...report.byMonth].sort((a, b) => a.key.localeCompare(b.key));
  const latestMonth = months.at(-1)?.key;
  table(
    "Month-by-month performance",
    ["Month", "Trades", "Total R", "Average R", "95% range", "Win rate", "Profit factor"],
    months.map((row) => [
      `${monthLabel(row.key)}${row.key === latestMonth ? " (latest)" : ""}`,
      String(row.summary.trades),
      formatR(row.summary.totalR),
      formatR(row.summary.avgR),
      formatRange(row.summary.ciLowR, row.summary.ciHighR),
      formatPercent(row.summary.winRatePct),
      formatProfitFactor(row.summary.profitFactor),
    ]),
  );
  if (months.length > 0) {
    paragraph("Only months with recorded trades are listed. A month absent from this table had no trades in this report; that does not establish what happened outside the tested data.");
  }

  table(
    "Results by pair",
    ["Pair", "Trades", "Windows", "Total R", "Average R", "95% range", "Win rate", "Profit factor"],
    report.byPair.map((row) => [
      row.key,
      String(row.summary.trades),
      String(row.folds),
      formatR(row.summary.totalR),
      formatR(row.summary.avgR),
      formatRange(row.summary.ciLowR, row.summary.ciHighR),
      formatPercent(row.summary.winRatePct),
      formatProfitFactor(row.summary.profitFactor),
    ]),
  );
  table(
    "How trades ended",
    ["Exit reason", "Trades", "Share", "Total R", "Average R", "95% range", "Win rate", "Profit factor"],
    breakdownRows(report.byExitReason, true),
  );
  table(
    "Results by direction",
    ["Direction", "Trades", "Total R", "Average R", "95% range", "Win rate", "Profit factor"],
    breakdownRows(report.byDirection),
  );
  table(
    "Results by entry session (UTC)",
    ["Session", "Trades", "Total R", "Average R", "95% range", "Win rate", "Profit factor"],
    breakdownRows(report.bySession),
  );
  table(
    "Parameter sensitivity",
    ["Setting value", "Trades", "Total R", "Average R", "95% range", "Win rate", "Profit factor"],
    report.sensitivity.map((row) => [
      String(row.value ?? "default"),
      String(row.summary.trades),
      formatR(row.summary.totalR),
      formatR(row.summary.avgR),
      formatRange(row.summary.ciLowR, row.summary.ciHighR),
      formatPercent(row.summary.winRatePct),
      formatProfitFactor(row.summary.profitFactor),
    ]),
  );

  heading("Cumulative R curve");
  paragraph("The curve adds each trade's result in R to the running total, with trades ordered from oldest to newest. A rising line means cumulative R increased over that section of the test; it does not predict the next trade.");
  const validPoints = curve.filter((point) => Number.isFinite(point.total));
  if (validPoints.length < 2) {
    paragraph("A curve could not be drawn because the report does not contain at least two valid curve points.");
  } else {
    const chartHeight = 48;
    ensureSpace(chartHeight + 12);
    const chartTop = y;
    const chartBottom = chartTop + chartHeight;
    const chartLeft = left + 10;
    const chartRight = right - 4;
    const values = validPoints.map((point) => point.total);
    const min = Math.min(0, ...values);
    const max = Math.max(0, ...values);
    const range = max - min || 1;
    const pointX = (index: number) => chartLeft + (index / (validPoints.length - 1)) * (chartRight - chartLeft);
    const pointY = (value: number) => chartBottom - ((value - min) / range) * chartHeight;
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.25);
    doc.line(chartLeft, chartTop, chartLeft, chartBottom);
    doc.line(chartLeft, chartBottom, chartRight, chartBottom);
    if (min < 0 && max > 0) {
      doc.setDrawColor(203, 213, 225);
      doc.line(chartLeft, pointY(0), chartRight, pointY(0));
    }
    doc.setDrawColor(8, 145, 178);
    doc.setLineWidth(0.6);
    for (let index = 1; index < validPoints.length; index += 1) {
      doc.line(pointX(index - 1), pointY(validPoints[index - 1].total), pointX(index), pointY(validPoints[index].total));
    }
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(`${max.toFixed(2)}R`, left, chartTop + 2);
    doc.text(`${min.toFixed(2)}R`, left, chartBottom);
    doc.text(`Trade ${validPoints[0].trade}`, chartLeft, chartBottom + 5);
    doc.text(`Trade ${validPoints[validPoints.length - 1].trade}`, chartRight, chartBottom + 5, { align: "right" });
    y = chartBottom + 12;
  }

  heading("Drawdown and outcome range");
  if (!report.monteCarlo) {
    paragraph("A reshuffled-outcome simulation was not available for this report.");
  } else {
    const simulation = report.monteCarlo;
    paragraph(
      `The test reshuffled the observed trade results ${simulation.runs.toLocaleString("en-US")} times, using ${simulation.riskPercent}% risk per trade. This describes possible sequences of this sample; it is not a forecast. The typical maximum drop from a previous peak was ${simulation.medianMaxDrawdownPct.toFixed(1)}%, and 5% of simulated runs had a larger drop than ${simulation.p95MaxDrawdownPct.toFixed(1)}%.`,
    );
    table("Simulation results", ["Measure", "Result"], [
      summaryRow("Trades per simulated run", String(simulation.tradesPerRun)),
      summaryRow("Median maximum drawdown", `${simulation.medianMaxDrawdownPct.toFixed(1)}%`),
      summaryRow("95th-percentile maximum drawdown", `${simulation.p95MaxDrawdownPct.toFixed(1)}%`),
      summaryRow("Median simulated return", `${simulation.medianReturnPct.toFixed(1)}%`),
      summaryRow("5th-percentile simulated return", `${simulation.p5ReturnPct.toFixed(1)}%`),
      summaryRow("Simulations ending below the starting balance", `${simulation.probabilityOfLossPct.toFixed(1)}%`),
    ]);
  }

  heading("How to read this report");
  paragraph("R is a unit of risk: if one trade's planned loss at its stop is 1R, a result of +2R is twice that risk before considering account-level sizing. Win rate alone does not measure profitability; average R and profit factor also matter. All figures are based on historical test data and modelled costs. Past performance is not a promise of future results, and this educational report is not financial advice.");

  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`${BRAND_NAME} | Strategy Tester`, left, pageHeight - 8);
    doc.text(`Page ${page} of ${totalPages}`, right, pageHeight - 8, { align: "right" });
  }

  return doc;
}

export function downloadStrategyReportPdf(
  report: StrategyReport,
  details: ReportPdfDetails,
  curve: CurvePoint[] = [],
) {
  createStrategyReportPdf(report, details, curve).save(strategyReportPdfFilename(details.strategyName, details.createdAt));
}
