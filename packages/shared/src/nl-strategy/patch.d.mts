export declare function applyMergePatch<T>(target: T, patch: unknown): T;

export type AdjustableNumber = { path: Array<string | number>; label: string; value: number; integer: boolean };
export declare function adjustableNumbers(definition: unknown): AdjustableNumber[];
export declare function setNumberAt<T>(definition: T, path: Array<string | number>, value: number): T;
