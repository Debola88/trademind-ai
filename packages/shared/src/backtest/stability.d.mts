export type StabilitySetting = { path: string; label: string; value: number; whole: boolean };
export type StabilityCell = { a: number; b: number; trades: number; avgR: number | null; winRatePct: number | null; invalid?: boolean };
export type StabilityVerdict = {
  verdict: "plateau" | "mixed" | "spike" | "none" | "unknown";
  positivePct: number | null;
  title: string;
  note: string;
};

export declare const GRID_FACTORS: number[];
export declare const MIN_CELL_TRADES: number;
export declare function stabilitySettings(definition: unknown): StabilitySetting[];
export declare function gridValues(setting: StabilitySetting): number[];
export declare function withSettings(definition: unknown, a: { path: string; value: number }, b: { path: string; value: number }): unknown | null;
export declare function stabilityVerdict(cells: StabilityCell[], current: { a: number; b: number }): StabilityVerdict;
