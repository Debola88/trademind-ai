export type LintLevel = "never" | "warning" | "info";
export type LintFinding = { level: LintLevel; path: string; message: string };
export type LintResult = { findings: LintFinding[]; sides: { long: "never" | "ok" | "none"; short: "never" | "ok" | "none" } };
export declare function lintStrategy(definition: unknown): LintResult;
/** A finding's place in words, e.g. "Buy rule, condition 4". */
export declare function describeLintPath(path: string): string;
/** True when no entry rule the strategy has can ever fire, so a test cannot produce a trade. */
export declare function cannotTrade(result: LintResult): boolean;
