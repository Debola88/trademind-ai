export type Choice = { id: string; label: string };
export type Review = { followedPlan: "yes" | "partly" | "no" | null; moods: string[]; tags: string[]; lesson: string };
export type JournalInsight = { id: string; tone: "warn" | "good" | "info"; title: string; detail: string; kind: "plan" | "mood" | "tag" | "count" };

export declare const FOLLOWED_PLAN: readonly Choice[];
export declare const MOODS: readonly Choice[];
export declare const TAGS: readonly Choice[];
export declare const LESSON_MAX: number;
export declare const MIN_INSIGHT_TRADES: number;
export declare function validateReview(input: unknown): { ok: true; value: Review } | { ok: false; error: string };
export declare function journalInsights(
  trades: Array<{ r: number | null; pnl: number; review: Pick<Review, "followedPlan" | "moods" | "tags"> | null }>,
): { reviewed: number; closed: number; insights: JournalInsight[] };
