export declare function parsePlatformTime(text: string): number | null;
export declare function parseTradeList(text: string): {
  entries: { ms: number; direction: "BUY" | "SELL" }[];
  rowsRead: number;
  problem: string | null;
};
export type ParityResult = {
  offsetHours: number;
  testerCount: number;
  platformCount: number;
  exact: number;
  withinOneCandle: number;
  onlyTester: number[];
  onlyPlatform: number[];
  onlyTesterCount: number;
  onlyPlatformCount: number;
  share: number;
  verdict: "none" | "close" | "partial" | "different";
};
export declare function compareEntries(testerMs: number[], platformMs: number[], candleMs: number): ParityResult | null;
