import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";

const testFiles = readdirSync("tests")
  .filter((file) => file.endsWith(".test.mjs"))
  .map((file) => `tests/${file}`);
const result = spawnSync(
  process.execPath,
  // The second import lets components with CSS modules or next/font render in Node.
  ["--import", "tsx", "--import", "./tests/fixtures/register-next-assets.mjs", "--test", ...testFiles],
  {
    stdio: "inherit",
    // Lets tests import the app's components: the app's tsconfig has the JSX
    // transform and the "@/..." path alias.
    env: { ...process.env, TSX_TSCONFIG_PATH: "apps/web/tsconfig.json" },
  },
);

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
