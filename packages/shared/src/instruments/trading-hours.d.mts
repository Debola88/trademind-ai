import type { Instrument, TradingHours } from "./registry.mjs";

export type ZonedParts = { year: number; month: number; day: number; isoDay: number; minutes: number };

export declare function zonedParts(date: Date, tz: string): ZonedParts;
export declare function zonedTimeToUtc(parts: Omit<ZonedParts, "isoDay">, tz: string): Date;
export declare function isMarketOpen(instrument: Pick<Instrument, "tradingHours">, date: Date): boolean;
export declare function openMinutesBetween(instrument: Pick<Instrument, "tradingHours">, from: Date, to: Date, maxDays?: number): number;
export declare function currentSession(instrument: Pick<Instrument, "tradingHours">, date: Date, maxHours?: number): { openFor: number; closedBefore: number };
export declare function openHoursPerWeek(instrument: Pick<Instrument, "tradingHours">): number;
export declare function weeklyCloseMinute(instrument: { tradingHours: TradingHours }): number | null;
export declare function minutesUntilWeeklyClose(instrument: { tradingHours: TradingHours }, date: Date): number | null;
export declare function marketStatus(instrument: Pick<Instrument, "tradingHours">, now?: Date): { open: boolean; changesAt: Date | null };
export declare function rolloverDays(fromMs: number, toMs: number, tripleDay: number | null | undefined): number;
