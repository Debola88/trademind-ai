export type FlagName = "liveExecution" | "cfd" | "community" | "nlStrategy" | "aiReviews";

export declare const FLAG_NAMES: readonly FlagName[];
export declare function isEnabled(name: FlagName, env?: Record<string, string | undefined>): boolean;
export declare function flagEnvName(name: FlagName): string;
