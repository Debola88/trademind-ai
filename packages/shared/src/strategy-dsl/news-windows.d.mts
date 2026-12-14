export type NewsEventId = "us_morning" | "us_afternoon" | "uk_morning" | "euro_morning";
export type NewsFilter = { events: NewsEventId[]; minutesBefore: number; minutesAfter: number };
export declare const NEWS_EVENTS: Readonly<Record<NewsEventId, { label: string; zone: string; hour: number; minute: number }>>;
export declare const NEWS_MAX_MINUTES: number;
export declare function releaseInstants(events: NewsEventId[], dayStart: number): number[];
export declare function newsBlackout(filter: NewsFilter): (decisionMs: number) => boolean;
export declare function describeNewsFilter(filter: NewsFilter): string;
