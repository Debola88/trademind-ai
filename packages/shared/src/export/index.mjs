import { ExportError, exportProblems } from "./common.mjs";
import { toMql5 } from "./mql5.mjs";
import { toPine } from "./pine.mjs";
import { assertValidStrategy } from "../strategy-dsl/schema.mjs";

export { ExportError };

/** What can be exported for a definition: for each platform, the blocking reasons (empty = it can be exported). */
export function exportReport(input) {
  const definition = assertValidStrategy(input);
  return { pine: exportProblems(definition, "pine"), mql5: exportProblems(definition, "mql5") };
}

/** @param {"pine"|"mql5"} platform */
export function exportStrategy(input, platform) {
  return platform === "pine" ? toPine(input) : toMql5(input);
}
