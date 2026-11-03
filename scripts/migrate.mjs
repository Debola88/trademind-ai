// npm run db:migrate              apply pending migrations
// npm run db:migrate -- --status  show what is applied (changes nothing)
// npm run db:migrate -- --baseline 009   record 001-009 as applied without running them
import { readFile, readdir } from "node:fs/promises";
import pg from "pg";
import { migrationStatus, runMigrations, sortMigrations } from "./lib/migrations.mjs";

async function loadEnv() {
  for (const filename of [".env.local", ".env"]) {
    let text;
    try {
      text = await readFile(new URL(`../${filename}`, import.meta.url), "utf8");
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!match || process.env[match[1]] !== undefined) continue;
      process.env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, "$2");
    }
  }
}

await loadEnv();
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set (.env.local or the environment).");
  process.exit(1);
}
const args = process.argv.slice(2);
const baselineAt = args.indexOf("--baseline");
const baseline = baselineAt >= 0 ? Number(args[baselineAt + 1]) : null;
if (baselineAt >= 0 && !Number.isInteger(baseline)) {
  console.error("--baseline needs a number, for example --baseline 009");
  process.exit(1);
}

const dir = new URL("../packages/database/migrations/", import.meta.url);
const names = sortMigrations(await readdir(dir));
const files = await Promise.all(names.map(async (name) => ({ name, sql: await readFile(new URL(name, dir), "utf8") })));

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: /sslmode=|neon\.tech/.test(process.env.DATABASE_URL) ? { rejectUnauthorized: true } : undefined });
await client.connect();
try {
  if (args.includes("--status")) {
    const status = await migrationStatus(client, names);
    console.log(status.tracked ? "" : "No migration history recorded yet.");
    for (const name of status.applied) console.log(`  applied  ${name}`);
    for (const name of status.pending) console.log(`  pending  ${name}`);
  } else {
    const result = await runMigrations(client, files, { baseline, log: console.log });
    console.log(result.applied.length || result.recorded.length ? "Done." : "Nothing to apply.");
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await client.end();
}
