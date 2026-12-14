export declare function normalCdf(z: number): number;
export type LuckCheck = { t: number; pSingle: number; pAdjusted: number; tries: number; verdict: "holds" | "could_be_luck" | "no_edge" };
export declare function luckCheck(input: { avgR: number | null; stdR: number | null; trades: number; tries: number }): LuckCheck | null;
