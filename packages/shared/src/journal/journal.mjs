// The trade journal's fixed choices, review checks, and the insights built
// from reviewed trades. Pure, so the server and the browser agree.

export const FOLLOWED_PLAN = Object.freeze([
  { id: "yes", label: "Followed my rules" },
  { id: "partly", label: "Partly" },
  { id: "no", label: "Broke my rules" },
]);

export const MOODS = Object.freeze([
  { id: "calm", label: "Calm" },
  { id: "confident", label: "Confident" },
  { id: "anxious", label: "Anxious" },
  { id: "fomo", label: "Fear of missing out" },
  { id: "revenge", label: "Revenge trading" },
  { id: "bored", label: "Bored" },
  { id: "tired", label: "Tired" },
]);

export const TAGS = Object.freeze([
  { id: "good-setup", label: "Textbook setup" },
  { id: "early-entry", label: "Entered too early" },
  { id: "late-entry", label: "Entered too late" },
  { id: "moved-stop", label: "Moved my stop" },
  { id: "cut-winner", label: "Cut a winner early" },
  { id: "held-loser", label: "Held a loser too long" },
  { id: "news", label: "News moved it" },
  { id: "overtrading", label: "Overtrading" },
  { id: "size-too-big", label: "Position too big" },
]);

export const LESSON_MAX = 1000;
/** Reviewed trades in a group before the journal says anything about it. */
export const MIN_INSIGHT_TRADES = 5;

const ids = (list) => new Set(list.map((item) => item.id));
const MOOD_IDS = ids(MOODS);
const TAG_IDS = ids(TAGS);
const PLAN_IDS = ids(FOLLOWED_PLAN);

/** Checks and cleans a review from the browser. Returns { ok, value } or { ok: false, error }. */
export function validateReview(input) {
  if (!input || typeof input !== "object") return { ok: false, error: "Send a review." };
  const followedPlan = input.followedPlan == null || input.followedPlan === "" ? null : input.followedPlan;
  if (followedPlan !== null && !PLAN_IDS.has(followedPlan)) return { ok: false, error: "Choose whether the trade followed your rules." };
  const list = (value, allowed, what) => {
    if (value == null) return [];
    if (!Array.isArray(value) || value.some((item) => !allowed.has(item))) throw new Error(`Unknown ${what}.`);
    return [...new Set(value)];
  };
  let moods;
  let tags;
  try {
    moods = list(input.moods, MOOD_IDS, "feeling");
    tags = list(input.tags, TAG_IDS, "tag");
  } catch (error) {
    return { ok: false, error: error.message };
  }
  const lesson = typeof input.lesson === "string" ? input.lesson.trim() : "";
  if (lesson.length > LESSON_MAX) return { ok: false, error: `Keep the lesson under ${LESSON_MAX} characters.` };
  return { ok: true, value: { followedPlan, moods, tags, lesson } };
}

const TONE_ORDER = { warn: 0, good: 1, info: 2 };
const labelOf = (list, id) => list.find((item) => item.id === id)?.label ?? id;
const r = (value) => `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(2)}R`;

function summarize(entries) {
  const withR = entries.filter((entry) => Number.isFinite(entry.r));
  const wins = entries.filter((entry) => entry.pnl > 0).length;
  return {
    trades: entries.length,
    avgR: withR.length > 0 ? withR.reduce((sum, entry) => sum + entry.r, 0) / withR.length : null,
    rTrades: withR.length,
    winRatePct: entries.length > 0 ? (wins / entries.length) * 100 : null,
  };
}

/**
 * What the reviews show: how trades went when the user followed their rules
 * or not, and with each feeling or tag. Only groups with enough reviewed
 * trades are reported, compared with the user's other reviewed trades.
 *
 * @param {Array<{ r: number | null; pnl: number; review: { followedPlan: string | null; moods: string[]; tags: string[] } | null }>} trades
 */
export function journalInsights(trades) {
  const reviewed = trades.filter((trade) => trade.review);
  const candidates = [];
  const keyOf = (members) => members.map((trade) => reviewed.indexOf(trade)).sort((a, b) => a - b).join(",");
  const consider = (id, label, members, kind) => {
    if (members.length < MIN_INSIGHT_TRADES) return;
    const rest = reviewed.filter((trade) => !members.includes(trade));
    const group = summarize(members);
    const others = summarize(rest);
    if (group.avgR == null || others.avgR == null || group.rTrades < MIN_INSIGHT_TRADES || others.rTrades < MIN_INSIGHT_TRADES) return;
    const gap = group.avgR - others.avgR;
    if (Math.abs(gap) < 0.25) return;
    candidates.push({
      id,
      tone: gap < 0 ? "warn" : "good",
      weight: Math.abs(gap) * members.length,
      title: gap < 0 ? `${label}: your trades do worse` : `${label}: your trades do better`,
      // The average is over the trades with a known R, so that is the count given.
      detail: `${r(group.avgR)} a trade over ${group.rTrades} reviewed trades, against ${r(others.avgR)} for the others${group.winRatePct != null ? ` (${Math.round(group.winRatePct)}% won)` : ""}.`,
      kind,
      key: keyOf(members),
      mirror: keyOf(rest),
    });
  };

  for (const plan of FOLLOWED_PLAN) {
    consider(`plan:${plan.id}`, plan.id === "yes" ? "When you follow your rules" : plan.id === "no" ? "When you break your rules" : "When you partly follow your rules", reviewed.filter((trade) => trade.review.followedPlan === plan.id), "plan");
  }
  for (const mood of MOODS) consider(`mood:${mood.id}`, `Feeling ${labelOf(MOODS, mood.id).toLowerCase()}`, reviewed.filter((trade) => trade.review.moods.includes(mood.id)), "mood");
  for (const tag of TAGS) consider(`tag:${tag.id}`, labelOf(TAGS, tag.id), reviewed.filter((trade) => trade.review.tags.includes(tag.id)), "tag");

  // One insight per distinct set of trades: when every "calm" trade is also a
  // "followed my rules" trade, saying it twice adds nothing, and the mirror
  // image (the same split seen from the other side) says it a third time.
  // Warnings are kept over good news, rules over feelings over tags.
  const order = { plan: 0, mood: 1, tag: 2 };
  candidates.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "warn" ? -1 : 1) || order[a.kind] - order[b.kind]);
  const seen = new Set();
  const insights = [];
  for (const { key, mirror, ...candidate } of candidates) {
    if (seen.has(key) || seen.has(mirror)) continue;
    seen.add(key);
    insights.push(candidate);
  }

  // The most common thing that went wrong, as a count (useful before results differ clearly).
  const mistakes = TAGS.filter((tag) => tag.id !== "good-setup" && tag.id !== "news")
    .map((tag) => ({ tag, count: reviewed.filter((trade) => trade.review.tags.includes(tag.id)).length }))
    .sort((a, b) => b.count - a.count)[0];
  // Not when that mistake already has its own insight above.
  if (mistakes && mistakes.count >= 3 && !insights.some((insight) => insight.id === `tag:${mistakes.tag.id}`)) {
    insights.push({
      id: "common-mistake",
      tone: "info",
      weight: mistakes.count / 10,
      title: `Your most common mistake: ${mistakes.tag.label.toLowerCase()}`,
      detail: `Tagged on ${mistakes.count} of your ${reviewed.length} reviewed trades.`,
      kind: "count",
    });
  }

  return {
    reviewed: reviewed.length,
    closed: trades.length,
    // Warnings first (on Free only the first insight shows), then good news, then counts; the biggest effect first within each.
    insights: insights
      .sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone] || b.weight - a.weight)
      .map(({ weight: _weight, ...insight }) => insight),
  };
}
