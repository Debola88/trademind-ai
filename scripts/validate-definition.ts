// Walk-forward test of a strategy definition on stored Tiingo candles.
//
//   npm run strategy:test -- --preset ema-breakout-swing
//   npm run strategy:test -- --file my-strategy.json --pairs EUR/USD,GBP/USD
//   npm run strategy:test -- --preset ema-breakout-swing --json report.json
//
// Read-only. Reads DATABASE_URL (and optional FORWARD_TEST_* cost settings)
// from .env.local / .env. Nothing is tuned unless --tune is given, e.g.
//   --tune stop.maxStopAtr=1.5,2,2.5
import { readFile, writeFile } from "node:fs/promises";
import pg from "pg";
import { buildReport } from "@trademind/shared/backtest/report";
import { runWalkForward } from "@trademind/shared/backtest/walk-forward";
import { getPreset, STRATEGY_PRESETS } from "@trademind/shared/strategy-dsl/presets";
// A script on the server: it may read the Pro presets' rules too.
import { getProPreset, PRO_PRESETS } from "@trademind/shared/strategy-dsl/pro-presets";
import { assertValidStrategy, PAIRS } from "@trademind/shared/strategy-dsl/schema";
import type { RSummary } from "@trademind/shared/strategy-validation";

async function loadLocalEnv() {
  for (const filename of [".env.local", ".env"]) {
    let contents: string;
    try {
      contents = await readFile(new URL(`../${filename}`, import.meta.url), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
    for (const line of contents.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!match) continue;
      let value = match[2];
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      process.env[match[1]] ??= value;
    }
  }
}

function argument(name: string) {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? null : (process.argv[index + 1] ?? null);
}

function readNumber(name: string, fallback: number) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

const formatR = (value: number | null) => (value === null ? "n/a" : `${value >= 0 ? "+" : ""}${value.toFixed(3)}R`);

function formatSummary(summary: RSummary) {
  const factor =
    summary.profitFactor === null ? "n/a" : Number.isFinite(summary.profitFactor) ? summary.profitFactor.toFixed(2) : "no losses";
  const interval =
    summary.ciLowR === null || summary.ciHighR === null ? "n/a" : `${formatR(summary.ciLowR)} to ${formatR(summary.ciHighR)}`;
  return `${String(summary.trades).padStart(4)} trades | avg ${formatR(summary.avgR)} (95% CI ${interval}) | win ${
    summary.winRatePct === null ? "n/a" : `${summary.winRatePct.toFixed(1)}%`
  } | PF ${factor}`;
}

const TIMEFRAME_TABLE = { M15: "15min", H1: "1h", H4: "4h" } as const;

async function main() {
  await loadLocalEnv();
  const presetId = argument("preset");
  const filePath = argument("file");
  if ((presetId === null) === (filePath === null)) {
    throw new Error(
      `Choose one of --preset <id> or --file <path>. Presets: ${[...STRATEGY_PRESETS, ...PRO_PRESETS].map((preset) => preset.id).join(", ")}.`,
    );
  }
  let raw: unknown;
  if (presetId !== null) {
    const preset = getPreset(presetId) ?? getProPreset(presetId);
    if (!preset) throw new Error(`Unknown preset "${presetId}".`);
    raw = preset.definition;
  } else {
    raw = JSON.parse(await readFile(filePath as string, "utf8"));
  }
  const definition = assertValidStrategy(raw);

  const pairs = (argument("pairs") ?? PAIRS.join(",")).split(",").map((pair) => pair.trim());
  for (const pair of pairs) {
    if (!(PAIRS as readonly string[]).includes(pair)) throw new Error(`Unsupported pair "${pair}".`);
  }
  const testDays = Number(argument("test-days") ?? 60);
  const tuneArgument = argument("tune");
  const tune = tuneArgument
    ? (() => {
        const [path, values] = tuneArgument.split("=");
        return { path, values: (values ?? "").split(",").map(Number) };
      })()
    : null;
  const jsonPath = argument("json");
  const costs = {
    spreadPips: readNumber("FORWARD_TEST_SPREAD_PIPS", 0.4),
    slippagePips: readNumber("FORWARD_TEST_SLIPPAGE_PIPS", 0.2),
    commissionPerLotPerSideUsd: readNumber("FORWARD_TEST_COMMISSION_USD_PER_LOT_PER_SIDE", 3.5),
  };

  console.log(`Strategy: ${definition.meta.name} (${definition.entryTimeframe} entries)`);
  console.log(
    `Costs: ${costs.spreadPips} pip spread, ${costs.slippagePips} pip slippage per side, $${costs.commissionPerLotPerSideUsd}/lot/side commission`,
  );
  console.log(
    tune
      ? `Tuning ${tune.path} over ${tune.values.join(", ")} on 180-day training windows, ${testDays}-day unseen tests.\n`
      : `Fixed rules, nothing tuned: rolling ${testDays}-day test windows after indicator warm-up.\n`,
  );

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not configured.");
  const client = new pg.Client({ connectionString, query_timeout: 120_000 });
  await client.connect();
  const history: Array<{ symbol: string; entry: ReturnType<typeof toCandles>; daily: ReturnType<typeof toCandles> }> = [];
  type Row = { candle_time: Date; open: string; high: string; low: string; close: string };
  const toCandles = (rows: Row[]) =>
    rows.map((row) => ({
      time: row.candle_time.toISOString(),
      open: Number(row.open),
      high: Number(row.high),
      low: Number(row.low),
      close: Number(row.close),
    }));
  try {
    await client.query("BEGIN READ ONLY");
    const load = async (symbol: string, timeframe: string) =>
      toCandles(
        (
          await client.query<Row>(
            `SELECT candle_time, open::text, high::text, low::text, close::text
             FROM market_candles
             WHERE symbol = $1 AND timeframe = $2 AND source = 'Tiingo'
             ORDER BY candle_time`,
            [symbol, timeframe],
          )
        ).rows,
      );
    for (const symbol of pairs) {
      history.push({
        symbol,
        entry: await load(symbol, TIMEFRAME_TABLE[definition.entryTimeframe]),
        daily: await load(symbol, "1day"),
      });
    }
    await client.query("ROLLBACK");
  } finally {
    await client.end();
  }

  const results = [];
  for (const { symbol, entry, daily } of history) {
    const started = Date.now();
    const result = runWalkForward({
      definition,
      symbol,
      entryCandles: entry,
      dailyCandles: daily,
      costs,
      testDays,
      tune,
    });
    results.push(result);
    console.log(
      `${symbol}: ${daily.length} daily / ${entry.length} ${TIMEFRAME_TABLE[definition.entryTimeframe]} candles, ${result.folds.length} folds (${((Date.now() - started) / 1000).toFixed(1)}s)`,
    );
    if (result.folds.length === 0) console.log("  Not enough history for a single test window.");
  }

  const report = buildReport(results);
  console.log("\n=== All pairs, out-of-sample only ===");
  console.log(formatSummary(report.pooled));
  if (report.openAtWindowEnd > 0) {
    console.log(`(${report.openAtWindowEnd} trades were still open at a window end and are marked to the last close.)`);
  }
  const section = (title: string, rows: Array<{ key: string; summary: RSummary }>) => {
    console.log(`\n=== ${title} ===`);
    for (const row of rows) console.log(`  ${row.key.padEnd(30)} ${formatSummary(row.summary)}`);
  };
  section("By pair", report.byPair);
  section("By direction", report.byDirection);
  console.log("\n=== How trades ended ===");
  for (const row of report.byExitReason) {
    console.log(`  ${row.key.padEnd(20)} ${String(row.summary.trades).padStart(4)} (${row.sharePct.toFixed(0)}%) avg ${formatR(row.summary.avgR)}`);
  }
  section("By session (entry time, UTC)", report.bySession);
  section("By month", report.byMonth);
  if (report.sensitivity.length > 0) {
    section("Each setting held fixed across all test windows", report.sensitivity.map((row) => ({ key: String(row.value), summary: row.summary })));
  }
  if (report.monteCarlo) {
    console.log("\n=== Monte Carlo (2,000 resamples, 1% risk per trade) ===");
    console.log(`  Max drawdown: median ${report.monteCarlo.medianMaxDrawdownPct.toFixed(1)}%, 95th percentile ${report.monteCarlo.p95MaxDrawdownPct.toFixed(1)}%`);
    console.log(`  Return over ${report.monteCarlo.tradesPerRun} trades: median ${report.monteCarlo.medianReturnPct.toFixed(1)}%, 5th percentile ${report.monteCarlo.p5ReturnPct.toFixed(1)}%`);
    console.log(`  Chance of finishing below the starting balance: ${report.monteCarlo.probabilityOfLossPct.toFixed(1)}%`);
  }
  console.log(`\n=== Go-live gate (walk-forward): ${report.gate.passed ? "PASSED" : "NOT PASSED"} ===`);
  for (const check of report.gate.checks) {
    console.log(`  [${check.passed ? "x" : " "}] ${check.label} (actual: ${check.actual})`);
  }
  console.log("\nPast results, not a prediction. Passing is evidence of an edge in past data, not a guarantee.");

  if (jsonPath) {
    await writeFile(jsonPath, JSON.stringify({ definition, costs, results, report }, null, 2));
    console.log(`Full result saved to ${jsonPath}`);
  }
}

main().catch((error) => {
  const code = (error as NodeJS.ErrnoException)?.code;
  console.error(
    code === "ECONNREFUSED"
      ? "Could not connect to the database in DATABASE_URL. Is it running?"
      : error instanceof Error && error.message
        ? error.message
        : error,
  );
  process.exitCode = 1;
});
