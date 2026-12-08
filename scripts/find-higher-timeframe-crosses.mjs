// npx tsx scripts/find-higher-timeframe-crosses.mjs
//
// Read-only. Lists saved strategies, tested versions and running deployments
// whose rules use a "crosses above/below" on a series from a longer timeframe
// than the entry chart (for example a daily cross in an hourly strategy).
//
// Until 2026-12, such a cross counted as true on every entry candle until the
// longer-timeframe candle changed, so a trade could enter hours after the
// cross. It now counts only on the candle where it happens. These strategies
// therefore trade less than before, and their earlier test results no longer
// describe how they behave: their owners should re-test them.
import pg from "pg";
import { loadEnvironment } from "../apps/api/src/load-env.ts";

/** The paths of crosses that involve a series on another timeframe. */
export function higherTimeframeCrosses(definition) {
  const found = [];
  const series = definition?.series ?? {};
  const entry = definition?.entryTimeframe;
  const nameOf = (operand) => (typeof operand === "string" ? operand : operand && typeof operand === "object" ? operand.series : null);
  const isOther = (name) => {
    const timeframe = name ? series[name]?.timeframe : undefined;
    return timeframe !== undefined && timeframe !== entry;
  };
  const walk = (condition, path) => {
    if (!condition || typeof condition !== "object") return;
    for (const key of ["all", "any"]) {
      if (Array.isArray(condition[key])) condition[key].forEach((child, index) => walk(child, `${path}.${key}[${index}]`));
    }
    if (condition.not) walk(condition.not, `${path}.not`);
    if ((condition.op === "crossesAbove" || condition.op === "crossesBelow") && (isOther(nameOf(condition.left)) || isOther(nameOf(condition.right)))) {
      found.push(path);
    }
  };
  for (const side of ["long", "short"]) {
    walk(definition?.entry?.[side], `entry.${side}`);
    (definition?.exits?.[side] ?? []).forEach((exit, index) => walk(exit, `exits.${side}[${index}]`));
  }
  return found;
}

async function main() {
  await loadEnvironment();
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set. Add it to .env or the environment.");
    process.exit(1);
  }
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    // A read-only transaction: this script cannot change anything.
    await client.query("BEGIN READ ONLY");
    const saved = await client.query(
      `SELECT s.id, s.name, u.email, u.username, s.definition
         FROM tester_strategies AS s JOIN auth_users AS u ON u.id = s.user_id ORDER BY u.email, s.name`,
    );
    const deployments = await client.query(
      `SELECT d.id, d.status, u.email, u.username, v.definition
         FROM strategy_deployments AS d
         JOIN tester_strategy_versions AS v ON v.id = d.version_id
         JOIN auth_users AS u ON u.id = d.user_id
        WHERE d.status <> 'stopped' ORDER BY u.email`,
    );
    await client.query("ROLLBACK");

    const report = (title, rows, label) => {
      const hits = rows.map((row) => ({ row, paths: higherTimeframeCrosses(row.definition) })).filter((item) => item.paths.length > 0);
      console.log(`\n${title}: ${hits.length} of ${rows.length}`);
      for (const { row, paths } of hits) console.log(`  ${label(row)}  [${paths.join(", ")}]`);
    };
    report("Saved strategies with a higher-timeframe cross", saved.rows, (row) => `${row.name} — ${row.username ? `@${row.username}` : row.email}`);
    report("Running or paused deployments with a higher-timeframe cross", deployments.rows, (row) => `${row.id} (${row.status}) — ${row.username ? `@${row.username}` : row.email}`);
    console.log("\nNothing was changed. Ask these owners to re-test the listed strategies.");
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop())) {
  await main();
}
