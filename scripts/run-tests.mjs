import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtemp, readFile, rm, writeFile, mkdir, copyFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const buildRoot = await mkdtemp(path.join(os.tmpdir(), "trademind-tests-"));
const libOutput = buildRoot;

try {
  await mkdir(libOutput, { recursive: true });
  for (const filename of [
    "src/lib/backtest-engine.ts",
    "src/lib/technical-signals.ts",
    "src/lib/ai-signal-analysis.ts",
    "src/app/api/market/ingest/route.ts",
    "src/app/api/auth/logout/route.ts",
    "src/app/api/paper-trades/route.ts",
    "src/app/api/paper-trades/auto/route.ts",
    "src/lib/paper-trade-store.ts",
  ]) {
    const source = await readFile(path.join(projectRoot, filename), "utf8");
    const transpiled = ts.transpileModule(source, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
      },
      fileName: filename,
      reportDiagnostics: true,
    });
    const errors = (transpiled.diagnostics ?? []).filter(
      (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error,
    );
    if (errors.length > 0) {
      throw new Error(
        ts.formatDiagnosticsWithColorAndContext(errors, {
          getCanonicalFileName: (file) => file,
          getCurrentDirectory: () => projectRoot,
          getNewLine: () => "\n",
        }),
      );
    }
    const outputName = filename
      .replace(/^src\//, "")
      .replaceAll("/", "-")
      .replace(/\.ts$/, ".mjs");
    let output = transpiled.outputText;
    output = output.replaceAll(
      '"@/lib/london-momentum-rules.mjs"',
      '"./london-momentum-rules.mjs"',
    );
    output = output.replaceAll(
      '"next/server"',
      JSON.stringify(
        pathToFileURL(createRequire(import.meta.url).resolve("next/server"))
          .href,
      ),
    );
    if (filename.includes("api/market/ingest")) {
      output = output.replaceAll(
        '"@/lib/market-data-store"',
        '"./mock-market-ingest-store.mjs"',
      );
    } else if (filename.includes("api/paper-trades")) {
      output = output
        .replaceAll(
          '"@/lib/paper-trade-store"',
          '"./mock-paper-trade-store.mjs"',
        )
        .replaceAll(
          '"@/lib/market-data-store"',
          '"./mock-market-data-store.mjs"',
        )
        .replaceAll(
          '"@/lib/paper-trade-math.mjs"',
          '"./paper-trade-math.mjs"',
        )
        .replaceAll(
          '"@/lib/auth"',
          '"./mock-auth.mjs"',
        );
    } else if (filename.includes("api/auth/logout")) {
      output = output.replaceAll('"@/lib/auth"', '"./mock-auth.mjs"');
    } else if (filename.includes("paper-trade-store")) {
      output = output
        .replaceAll(
          '"@/lib/market-data-store"',
          '"./mock-database.mjs"',
        )
        .replaceAll(
          '"@/lib/paper-trade-math.mjs"',
          '"./paper-trade-math.mjs"',
        );
    }
    await writeFile(path.join(libOutput, outputName), output);
  }

  for (const filename of [
    "london-momentum-rules.mjs",
    "paper-trade-math.mjs",
    "mock-market-data-store.mjs",
    "mock-market-ingest-store.mjs",
    "mock-paper-trade-store.mjs",
    "mock-database.mjs",
    "mock-auth.mjs",
  ]) {
    await copyFile(
      filename.startsWith("mock-")
        ? path.join(projectRoot, "tests", "fixtures", filename)
        : path.join(projectRoot, "src", "lib", filename),
      path.join(libOutput, filename),
    );
  }

  const testFiles = [
    "tests/london-momentum-rules.test.mjs",
    "tests/trading-math.test.mjs",
    "tests/api-integration.test.mjs",
    "tests/auth-password.test.mjs",
    "tests/market-data-refresh.test.mjs",
    "tests/tiingo-market-data.test.mjs",
  ];
  const result = spawnSync(
    process.execPath,
    ["--test", ...testFiles.map((file) => path.join(projectRoot, file))],
    {
      cwd: projectRoot,
      stdio: "inherit",
      env: {
        ...process.env,
        TRADEMIND_TEST_BUILD_DIR: buildRoot,
      },
    },
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  await rm(buildRoot, { recursive: true, force: true });
}
