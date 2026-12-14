export declare const CRISES: ReadonlyArray<{ id: string; label: string; from: string; to: string }>;
export type CrisisRow = {
  id: string;
  label: string;
  from: string;
  to: string;
  status: "covered" | "partly" | "not_covered";
  trades: number;
  totalR: number | null;
  avgR: number | null;
  worstDropR: number | null;
  verdict: "held_up" | "struggled" | "no_trades" | "not_covered";
};
export declare function crisisReplay(trades: Array<{ entryMs: number; exitMs: number; r: number }>): { spanned: boolean; rows: CrisisRow[] };
