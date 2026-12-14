export type AccountCaps = { maxDailyLossPercent: number | null; maxOpenRiskPercent: number | null; cooldownLosses?: number | null; cooldownHours?: number | null };
export declare const COOLDOWN_LIMITS: { lossesMin: number; lossesMax: number; hoursMin: number; hoursMax: number };
export declare const ACCOUNT_CAP_LIMITS: { min: number; max: number };
export declare function parseAccountCaps(input: unknown): { caps: AccountCaps; error?: never } | { error: string; caps?: never };
export declare function accountCapBlock(input: { caps: AccountCaps | null; balance: number; lossToday: number; openRisk: number; newRisk: number; lossStreak?: number; hoursSinceLastTrade?: number }): string | null;
