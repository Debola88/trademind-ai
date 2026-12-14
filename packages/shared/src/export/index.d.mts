export declare class ExportError extends Error {
  problems: string[];
}
export type ExportedCode = { filename: string; code: string; notes: string[] };
export declare function exportReport(definition: unknown): { pine: string[]; mql5: string[] };
export declare function exportStrategy(definition: unknown, platform: "pine" | "mql5"): ExportedCode;
