// Prop-firm challenge rules used by the challenge simulator and Challenge Guard.
//
// The numbers come from each firm's public rules as published around the
// `checkedOn` date. Firms change them (and some vary by account size), so the
// app always tells people to check the firm's current rules before buying.
//
// Percentages are of the INITIAL account balance, which is how these firms
// state their limits. `dayResetUtcHour` is when the firm's trading day starts
// (FTMO and most others reset at midnight Central European time, about 22:00 or
// 23:00 UTC); 22 is used as the approximation.

export const PROP_RULES_CHECKED_ON = "2026-12-09";
// Added later from public rule summaries that agreed on these numbers; where
// sources differed (daily loss on some account sizes), the stricter common one is used.
const ADDED_2026_12_13 = "2026-12-13";

// Futures prop firms: 50K accounts, a $3,000 target (6%) and a $2,000 loss limit
// (4%) that trails the end-of-day high until it reaches the starting balance.
// A firm with no daily loss limit has its daily limit set to the full loss limit.
// They trade CME futures (ES, NQ, YM...) on platforms CorraTrade cannot connect
// to, so they are for the simulator only, never Challenge Guard.
const FUTURES_NOTE =
  "Futures firm: it trades CME futures (ES, NQ, YM) on its own platforms (Tradovate, Rithmic, TopstepX and similar), which CorraTrade cannot connect to. These odds use your index CFD test (US500, NAS100, US30) as a stand-in for the matching futures. Check its rules on automated trading before running any strategy there.";

/** @type {import("./rulesets.d.mts").PropRuleset[]} */
export const PROP_RULESETS = [
  {
    id: "ftmo-2step",
    firm: "FTMO",
    name: "FTMO Challenge (2-Step)",
    dayResetUtcHour: 22,
    phases: [
      { name: "Challenge", profitTargetPct: 10, maxDailyLossPct: 5, maxLossPct: 10, maxLossType: "static", minTradingDays: 4, minProfitableDays: 0, maxDays: null, bestDayMaxSharePct: null },
      { name: "Verification", profitTargetPct: 5, maxDailyLossPct: 5, maxLossPct: 10, maxLossType: "static", minTradingDays: 4, minProfitableDays: 0, maxDays: null, bestDayMaxSharePct: null },
    ],
    checkedOn: PROP_RULES_CHECKED_ON,
  },
  {
    id: "ftmo-1step",
    firm: "FTMO",
    name: "FTMO 1-Step",
    dayResetUtcHour: 22,
    phases: [
      { name: "Challenge", profitTargetPct: 10, maxDailyLossPct: 3, maxLossPct: 10, maxLossType: "trailing", minTradingDays: 0, minProfitableDays: 0, maxDays: null, bestDayMaxSharePct: 50 },
    ],
    checkedOn: PROP_RULES_CHECKED_ON,
  },
  {
    id: "fundednext-stellar-2step",
    firm: "FundedNext",
    name: "FundedNext Stellar 2-Step",
    dayResetUtcHour: 22,
    phases: [
      { name: "Phase 1", profitTargetPct: 8, maxDailyLossPct: 5, maxLossPct: 10, maxLossType: "static", minTradingDays: 5, minProfitableDays: 0, maxDays: null, bestDayMaxSharePct: null },
      { name: "Phase 2", profitTargetPct: 5, maxDailyLossPct: 5, maxLossPct: 10, maxLossType: "static", minTradingDays: 5, minProfitableDays: 0, maxDays: null, bestDayMaxSharePct: null },
    ],
    checkedOn: PROP_RULES_CHECKED_ON,
  },
  {
    id: "the5ers-high-stakes",
    firm: "The5ers",
    name: "The5ers High Stakes",
    dayResetUtcHour: 22,
    phases: [
      { name: "Step 1", profitTargetPct: 8, maxDailyLossPct: 5, maxLossPct: 10, maxLossType: "static", minTradingDays: 0, minProfitableDays: 3, maxDays: null, bestDayMaxSharePct: null },
      { name: "Step 2", profitTargetPct: 5, maxDailyLossPct: 5, maxLossPct: 10, maxLossType: "static", minTradingDays: 0, minProfitableDays: 3, maxDays: null, bestDayMaxSharePct: null },
    ],
    checkedOn: PROP_RULES_CHECKED_ON,
  },
  {
    id: "fundingpips-2step",
    firm: "FundingPips",
    name: "FundingPips 2-Step",
    dayResetUtcHour: 22,
    phases: [
      { name: "Step 1", profitTargetPct: 8, maxDailyLossPct: 5, maxLossPct: 10, maxLossType: "static", minTradingDays: 3, minProfitableDays: 0, maxDays: null, bestDayMaxSharePct: null },
      { name: "Step 2", profitTargetPct: 5, maxDailyLossPct: 5, maxLossPct: 10, maxLossType: "static", minTradingDays: 3, minProfitableDays: 0, maxDays: null, bestDayMaxSharePct: null },
    ],
    checkedOn: ADDED_2026_12_13,
  },
  {
    id: "alphacapital-pro-8",
    firm: "Alpha Capital",
    name: "Alpha Capital Alpha Pro 8%",
    dayResetUtcHour: 22,
    phases: [
      { name: "Phase 1", profitTargetPct: 8, maxDailyLossPct: 4, maxLossPct: 8, maxLossType: "static", minTradingDays: 3, minProfitableDays: 0, maxDays: null, bestDayMaxSharePct: null },
      { name: "Phase 2", profitTargetPct: 5, maxDailyLossPct: 4, maxLossPct: 8, maxLossType: "static", minTradingDays: 3, minProfitableDays: 0, maxDays: null, bestDayMaxSharePct: null },
    ],
    checkedOn: ADDED_2026_12_13,
  },
  {
    id: "fxify-2phase",
    firm: "FXIFY",
    name: "FXIFY Two-Phase",
    dayResetUtcHour: 22,
    phases: [
      { name: "Phase 1", profitTargetPct: 10, maxDailyLossPct: 4, maxLossPct: 10, maxLossType: "static", minTradingDays: 5, minProfitableDays: 0, maxDays: null, bestDayMaxSharePct: null },
      { name: "Phase 2", profitTargetPct: 5, maxDailyLossPct: 4, maxLossPct: 10, maxLossType: "static", minTradingDays: 5, minProfitableDays: 0, maxDays: null, bestDayMaxSharePct: null },
    ],
    checkedOn: ADDED_2026_12_13,
  },
  {
    id: "e8-classic",
    firm: "E8 Markets",
    name: "E8 Markets Classic (2-step)",
    dayResetUtcHour: 22,
    phases: [
      { name: "Phase 1", profitTargetPct: 8, maxDailyLossPct: 4, maxLossPct: 8, maxLossType: "static", minTradingDays: 0, minProfitableDays: 0, maxDays: null, bestDayMaxSharePct: null },
      { name: "Phase 2", profitTargetPct: 4, maxDailyLossPct: 4, maxLossPct: 8, maxLossType: "static", minTradingDays: 0, minProfitableDays: 0, maxDays: null, bestDayMaxSharePct: null },
    ],
    checkedOn: ADDED_2026_12_13,
  },
  {
    id: "blueguardian-standard-2step",
    firm: "Blue Guardian",
    name: "Blue Guardian Standard 2-Step",
    dayResetUtcHour: 22,
    phases: [
      { name: "Phase 1", profitTargetPct: 8, maxDailyLossPct: 4, maxLossPct: 8, maxLossType: "static", minTradingDays: 3, minProfitableDays: 0, maxDays: null, bestDayMaxSharePct: null },
      { name: "Phase 2", profitTargetPct: 4, maxDailyLossPct: 4, maxLossPct: 8, maxLossType: "static", minTradingDays: 3, minProfitableDays: 0, maxDays: null, bestDayMaxSharePct: null },
    ],
    checkedOn: ADDED_2026_12_13,
  },
  {
    id: "apex-50k-eod",
    firm: "Apex Trader Funding",
    name: "Apex Trader Funding 50K (EOD trailing)",
    venue: "futures",
    note: `${FUTURES_NOTE} Apex does not allow fully automated trading on funded accounts.`,
    dayResetUtcHour: 22,
    phases: [
      { name: "Evaluation", profitTargetPct: 6, maxDailyLossPct: 4, maxLossPct: 4, maxLossType: "trailing", minTradingDays: 0, minProfitableDays: 0, maxDays: null, bestDayMaxSharePct: null },
    ],
    checkedOn: ADDED_2026_12_13,
  },
  {
    id: "topstep-50k-combine",
    firm: "Topstep",
    name: "Topstep 50K Trading Combine",
    venue: "futures",
    note: `${FUTURES_NOTE} Topstep forbids orders sent from a server or VPS, which is how CorraTrade places trades.`,
    dayResetUtcHour: 22,
    phases: [
      { name: "Evaluation", profitTargetPct: 6, maxDailyLossPct: 4, maxLossPct: 4, maxLossType: "trailing", minTradingDays: 0, minProfitableDays: 0, maxDays: null, bestDayMaxSharePct: null },
    ],
    checkedOn: ADDED_2026_12_13,
  },
  {
    id: "lucid-50k",
    firm: "Lucid Trading",
    name: "Lucid Trading 50K",
    venue: "futures",
    note: `${FUTURES_NOTE}`,
    dayResetUtcHour: 22,
    phases: [
      { name: "Evaluation", profitTargetPct: 6, maxDailyLossPct: 2.4, maxLossPct: 4, maxLossType: "trailing", minTradingDays: 1, minProfitableDays: 0, maxDays: null, bestDayMaxSharePct: 50 },
    ],
    checkedOn: ADDED_2026_12_13,
  },
  {
    id: "tradeify-growth-50k",
    firm: "Tradeify",
    name: "Tradeify Growth 50K",
    venue: "futures",
    note: `${FUTURES_NOTE}`,
    dayResetUtcHour: 22,
    phases: [
      { name: "Evaluation", profitTargetPct: 6, maxDailyLossPct: 2.5, maxLossPct: 4, maxLossType: "trailing", minTradingDays: 1, minProfitableDays: 0, maxDays: null, bestDayMaxSharePct: null },
    ],
    checkedOn: ADDED_2026_12_13,
  },
  {
    id: "myfundedfutures-rapid-50k",
    firm: "MyFundedFutures",
    name: "MyFundedFutures Rapid 50K",
    venue: "futures",
    note: `${FUTURES_NOTE}`,
    dayResetUtcHour: 22,
    phases: [
      { name: "Evaluation", profitTargetPct: 6, maxDailyLossPct: 4, maxLossPct: 4, maxLossType: "trailing", minTradingDays: 0, minProfitableDays: 0, maxDays: null, bestDayMaxSharePct: null },
    ],
    checkedOn: ADDED_2026_12_13,
  },
];

/** The ruleset free accounts can simulate; every other preset and Custom are Pro. */
export const FREE_PROP_RULESET_ID = "ftmo-2step";

/** A profitable day (for minProfitableDays) closes at least this share of the initial balance. */
export const PROFITABLE_DAY_MIN_PCT = 0.5;

export function propRuleset(id) {
  return PROP_RULESETS.find((ruleset) => ruleset.id === id) ?? null;
}

const LIMITS = {
  profitTargetPct: [0.5, 50],
  maxDailyLossPct: [0.5, 20],
  maxLossPct: [1, 50],
  minTradingDays: [0, 60],
  minProfitableDays: [0, 60],
  maxDays: [1, 365],
  bestDayMaxSharePct: [10, 100],
};

function clampNumber(value, [low, high], fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(high, Math.max(low, number));
}

/**
 * Checks and cleans a ruleset from the browser or the database (Custom rules,
 * or a preset snapshot stored with a running strategy). Returns null when it
 * cannot be used.
 */
export function normalizeRuleset(input) {
  if (!input || typeof input !== "object") return null;
  const phases = Array.isArray(input.phases) ? input.phases.slice(0, 3) : [];
  if (phases.length === 0) return null;
  const clean = [];
  for (const phase of phases) {
    if (!phase || typeof phase !== "object") return null;
    clean.push({
      name: typeof phase.name === "string" && phase.name.trim() ? phase.name.trim().slice(0, 40) : `Phase ${clean.length + 1}`,
      profitTargetPct: clampNumber(phase.profitTargetPct, LIMITS.profitTargetPct, 10),
      maxDailyLossPct: clampNumber(phase.maxDailyLossPct, LIMITS.maxDailyLossPct, 5),
      maxLossPct: clampNumber(phase.maxLossPct, LIMITS.maxLossPct, 10),
      maxLossType: phase.maxLossType === "trailing" ? "trailing" : "static",
      minTradingDays: Math.round(clampNumber(phase.minTradingDays ?? 0, LIMITS.minTradingDays, 0)),
      minProfitableDays: Math.round(clampNumber(phase.minProfitableDays ?? 0, LIMITS.minProfitableDays, 0)),
      maxDays: phase.maxDays == null ? null : Math.round(clampNumber(phase.maxDays, LIMITS.maxDays, 30)),
      bestDayMaxSharePct: phase.bestDayMaxSharePct == null ? null : clampNumber(phase.bestDayMaxSharePct, LIMITS.bestDayMaxSharePct, 50),
    });
  }
  // A futures preset keeps its label and note; they are taken from the preset
  // itself, never from what was sent, so no free text comes in this way.
  const preset = typeof input.id === "string" ? propRuleset(input.id) : null;
  return {
    id: typeof input.id === "string" ? input.id.slice(0, 60) : "custom",
    ...(preset?.venue ? { venue: preset.venue } : {}),
    ...(preset?.note ? { note: preset.note } : {}),
    firm: typeof input.firm === "string" ? input.firm.slice(0, 40) : "Custom",
    name: typeof input.name === "string" && input.name.trim() ? input.name.trim().slice(0, 80) : "Custom rules",
    dayResetUtcHour: Math.round(clampNumber(input.dayResetUtcHour ?? 22, [0, 23], 22)),
    phases: clean,
    checkedOn: typeof input.checkedOn === "string" ? input.checkedOn.slice(0, 10) : null,
  };
}
