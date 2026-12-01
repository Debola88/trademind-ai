// npm run db:migrate [-- --baseline <n>] [-- --dry-run]
import pg from "pg";
import { MigrationError, runMigrations } from "../packages/database/migrate.mjs";
import { loadEnvironment } from "../apps/api/src/load-env.ts";

function parseArgs(argv) {
  const options = { dryRun: argv.includes("--dry-run") };
  const index = argv.indexOf("--baseline");
  if (index !== -1) {
    const value = Number(argv[index + 1]);
    if (!Number.isInteger(value) || value < 1) throw new MigrationError("--baseline needs a migration number, e.g. --baseline 11");
    options.baseline = value;
  }
  return options;
}

await loadEnvironment();
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set. Add it to .env or the environment.");
  process.exit(1);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
try {
  const options = parseArgs(process.argv.slice(2));
  await client.connect();
  await runMigrations({ client, ...options });
} catch (error) {
  console.error(error instanceof MigrationError ? error.message : error);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
