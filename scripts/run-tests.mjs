import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";

const testFiles = readdirSync("tests")
  .filter((file) => file.endsWith(".test.mjs"))
  .map((file) => `tests/${file}`);
const result = spawnSync(
  process.execPath,
  ["--import", "tsx", "--test", ...testFiles],
  { stdio: "inherit" },
);

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
