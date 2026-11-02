// Walk-forward validation of the Trend Pullback strategy on stored Tiingo data.
//
//   npm run strategy:validate               print the report
//   npm run strategy:validate -- --json out.json   also save the full result
//
// Reads DATABASE_URL (and optional FORWARD_TEST_* cost settings) from
// .env.local / .env. Read-only: it never writes to the database.
import { readFile, writeFile } from "node:fs/promises";
import {
  getCandles,
  getPool,
  marketSymbols,
} from "../apps/api/src/lib/market-data-store";
import {
  runTrendPullbackWalkForward,
  type WalkForwardResult,
} from "../apps/web/src/lib/backtesting/walk-forward";
import {
  evaluateGoLiveGate,
  monteCarloRisk,
  summarizeR,
  type RSummary,
} from "@trademind/shared/strategy-validation";
import { TREND_PULLBACK_STRATEGY_VERSION } from "@trademind/shared/strategy/trend-pullback";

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
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      process.env[match[1]] ??= value;
    }
  }
}

function readNumber(name: string, fallback: number) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

function formatR(value: number | null) {
  return value === null ? "n/a" : `${value >= 0 ? "+" : ""}${value.toFixed(3)}R`;
}

function formatSummary(summary: RSummary) {
  const pf =
    summary.profitFactor === null
      ? "n/a"
      : Number.isFinite(summary.profitFactor)
        ? summary.profitFactor.toFixed(2)
        : "no losses";
  const ci =
    summary.ciLowR === null || summary.ciHighR === null
      ? "n/a"
      : `${formatR(summary.ciLowR)} to ${formatR(summary.ciHighR)}`;
  return `${summary.trades} trades | avg ${formatR(summary.avgR)} (95% CI ${ci}) | win ${
    summary.winRatePct === null ? "n/a" : `${summary.winRatePct.toFixed(1)}%`
  } | PF ${pf}`;
}

async function main() {
  await loadLocalEnv();
  const jsonIndex = process.argv.indexOf("--json");
  const jsonPath = jsonIndex === -1 ? null : process.argv[jsonIndex + 1];
  const costs = {
    spreadPips: readNumber("FORWARD_TEST_SPREAD_PIPS", 0.4),
    slippagePips: readNumber("FORWARD_TEST_SLIPPAGE_PIPS", 0.2),
    commissionPerLotPerSideUsd: readNumber("FORWARD_TEST_COMMISSION_USD_PER_LOT_PER_SIDE", 3.5),
  };

  console.log(`Walk-forward validation: ${TREND_PULLBACK_STRATEGY_VERSION} (H1 entries)`);
  console.log(
    `Costs: ${costs.spreadPips} pip spread, ${costs.slippagePips} pip slippage per side, $${costs.commissionPerLotPerSideUsd}/lot/side commission`,
  );
  console.log("Windows: 180-day training, 60-day unseen test, rolling forward.\n");

  const results: WalkForwardResult[] = [];
  for (const symbol of marketSymbols) {
    const [daily, hourly] = await Promise.all([
      getCandles({ symbol, timeframe: "1day", limit: 20_000 }),
      getCandles({ symbol, timeframe: "1h", limit: 20_000 }),
    ]);
    const started = Date.now();
    const result = runTrendPullbackWalkForward({
      symbol,
      dailyCandles: daily.candles,
      hourlyCandles: hourly.candles,
      costs,
    });
    results.push(result);
    const summary = summarizeR(result.outOfSampleTrades.map((trade) => trade.netR));
    console.log(
      `${symbol}: ${daily.candles.length} daily / ${hourly.candles.length} hourly candles, ${result.folds.length} folds (${((Date.now() - started) / 1000).toFixed(1)}s)`,
    );
    if (result.folds.length === 0) {
      console.log(
        "  Not enough history for a single train + test fold. Needs 200+ daily candles and about 8 months of hourly candles after them.",
      );
      console.log("  Load history with: npm run market-data:backfill -- 10000\n");
      continue;
    }
    console.log(`  Out-of-sample: ${formatSummary(summary)}`);
    console.log(
      `  Chosen stop limit per fold (ATR): ${result.folds.map((fold) => fold.chosenMaxStopAtr).join(", ")}\n`,
    );
  }

  const pooled = results.flatMap((result) => result.outOfSampleTrades);
  const pooledR = pooled.map((trade) => trade.netR);
  console.log("=== All pairs, out-of-sample only ===");
  console.log(formatSummary(summarizeR(pooledR)));
  const openAtWindowEnd = pooled.filter((trade) => !trade.closedInWindow).length;
  if (openAtWindowEnd > 0) {
    console.log(`(${openAtWindowEnd} trades were still open at a window end and are marked to the last close.)`);
  }

  console.log("\n=== Sensitivity: each stop limit held fixed across all test windows ===");
  const candidates = results[0]?.sensitivity.map((entry) => entry.maxStopAtr) ?? [];
  for (const maxStopAtr of candidates) {
    const trades = results.flatMap(
      (result) => result.sensitivity.find((entry) => entry.maxStopAtr === maxStopAtr)?.trades ?? [],
    );
    console.log(`  ${maxStopAtr.toFixed(1)} ATR: ${formatSummary(summarizeR(trades.map((trade) => trade.netR)))}`);
  }
  console.log("  A real edge should stay positive across neighbouring settings, not only at one.");

  const risk = monteCarloRisk(pooledR, { riskPercent: 1 });
  if (risk) {
    console.log("\n=== Monte Carlo (2,000 resamples, 1% risk per trade) ===");
    console.log(
      `  Max drawdown: median ${risk.medianMaxDrawdownPct.toFixed(1)}%, 95th percentile ${risk.p95MaxDrawdownPct.toFixed(1)}%`,
    );
    console.log(
      `  Return over ${risk.tradesPerRun} trades: median ${risk.medianReturnPct.toFixed(1)}%, 5th percentile ${risk.p5ReturnPct.toFixed(1)}%`,
    );
    console.log(`  Chance of finishing below the starting balance: ${risk.probabilityOfLossPct.toFixed(1)}%`);
  }

  const gate = evaluateGoLiveGate(pooledR);
  console.log(`\n=== Go-live gate (walk-forward): ${gate.passed ? "PASSED" : "NOT PASSED"} ===`);
  for (const check of gate.checks) {
    console.log(`  [${check.passed ? "x" : " "}] ${check.label} (actual: ${check.actual})`);
  }
  console.log(
    "\nPassing is evidence of an edge in past data, not a guarantee. The live forward-test gate on the Signals page must also pass before charging for signals.",
  );

  if (jsonPath) {
    await writeFile(
      jsonPath,
      JSON.stringify(
        { strategyVersion: TREND_PULLBACK_STRATEGY_VERSION, costs, results, gate, monteCarlo: risk },
        null,
        2,
      ),
    );
    console.log(`Full result saved to ${jsonPath}`);
  }
}

main()
  .catch((error) => {
    const code = (error as NodeJS.ErrnoException)?.code;
    console.error(
      code === "ECONNREFUSED"
        ? "Could not connect to the database in DATABASE_URL. Is it running?"
        : error instanceof Error && error.message
          ? error.message
          : error,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await getPool().end();
    } catch {
      // No pool was created (for example DATABASE_URL is missing).
    }
  });
