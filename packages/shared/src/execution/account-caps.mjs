// Limits across everything a person trades on one broker account, on top of
// each strategy's own limits. Two caps, both optional, both a percentage of
// that account's balance:
//   maxDailyLossPercent  stop opening trades once today's realized losses, over
//                        all strategies on the account, reach it
//   maxOpenRiskPercent   the money at risk in all open and waiting trades
//                        together (each trade's distance to its stop), including
//                        the new one, may not exceed it
//   cooldownLosses +     after that many losing trades in a row (all strategies
//   cooldownHours        on the account), no new trades for that many hours: a
//                        pause to stop a bad run turning into a worse one

export const ACCOUNT_CAP_LIMITS = Object.freeze({ min: 0.1, max: 50 });
export const COOLDOWN_LIMITS = Object.freeze({ lossesMin: 2, lossesMax: 10, hoursMin: 1, hoursMax: 72 });

/** Validates and cleans caps from the user. Returns { caps } or { error }. */
export function parseAccountCaps(input) {
  if (input === null || typeof input !== "object" || Array.isArray(input)) return { error: "Send the caps as an object." };
  const caps = {};
  for (const key of ["maxDailyLossPercent", "maxOpenRiskPercent"]) {
    const value = input[key];
    if (value === null || value === undefined || value === "") {
      caps[key] = null;
      continue;
    }
    if (typeof value !== "number" || !Number.isFinite(value) || value < ACCOUNT_CAP_LIMITS.min || value > ACCOUNT_CAP_LIMITS.max) {
      return { error: `Each cap must be a percentage between ${ACCOUNT_CAP_LIMITS.min} and ${ACCOUNT_CAP_LIMITS.max}, or empty for no cap.` };
    }
    caps[key] = Math.round(value * 100) / 100;
  }
  // The cool-down needs both numbers, or neither.
  const cool = {};
  for (const [key, min, max, label] of [["cooldownLosses", COOLDOWN_LIMITS.lossesMin, COOLDOWN_LIMITS.lossesMax, "losses in a row"], ["cooldownHours", COOLDOWN_LIMITS.hoursMin, COOLDOWN_LIMITS.hoursMax, "hours"]]) {
    const value = input[key];
    if (value === null || value === undefined || value === "") {
      cool[key] = null;
    } else if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
      return { error: `The cool-down's ${label} must be a whole number from ${min} to ${max}, or empty.` };
    } else {
      cool[key] = value;
    }
  }
  if ((cool.cooldownLosses === null) !== (cool.cooldownHours === null)) {
    return { error: "Set both the number of losses in a row and the hours of cool-down, or leave both empty." };
  }
  return { caps: { ...caps, ...cool } };
}

/**
 * The reason a new trade may not be opened on the account, or null.
 * @param {{ caps: { maxDailyLossPercent: number|null, maxOpenRiskPercent: number|null } | null, balance: number, lossToday: number, openRisk: number, newRisk: number }} input
 *   openRisk: risk of the trades already open or waiting on the account, not counting the new one
 */
export function accountCapBlock({ caps, balance, lossToday, openRisk, newRisk, lossStreak = 0, hoursSinceLastTrade = Infinity }) {
  if (!caps || !(balance > 0)) return null;
  if (caps.cooldownLosses != null && caps.cooldownHours != null && lossStreak >= caps.cooldownLosses && hoursSinceLastTrade < caps.cooldownHours) {
    const left = Math.max(1, Math.ceil(caps.cooldownHours - hoursSinceLastTrade));
    return `Cool-down: ${lossStreak} losing trades in a row across your strategies on this account, so no new trades for about ${left} more hour${left === 1 ? "" : "s"} (your ${caps.cooldownHours}-hour cool-down).`;
  }
  if (caps.maxDailyLossPercent !== null && lossToday >= balance * (caps.maxDailyLossPercent / 100)) {
    return `Your account-wide daily loss cap of ${caps.maxDailyLossPercent}% has been reached across all your strategies on this account today.`;
  }
  if (caps.maxOpenRiskPercent !== null && openRisk + newRisk > balance * (caps.maxOpenRiskPercent / 100) + 1e-9) {
    const used = ((openRisk / balance) * 100).toFixed(2);
    return `This trade would take the risk open on this account over your ${caps.maxOpenRiskPercent}% cap (${used}% is already at risk across your strategies).`;
  }
  return null;
}
