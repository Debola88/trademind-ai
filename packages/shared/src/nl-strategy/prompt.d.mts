export declare const MAX_DESCRIPTION_LENGTH: number;
export declare const MAX_REPAIR_ROUNDS: number;
export declare const ENVELOPE_SCHEMA: Readonly<Record<string, unknown>>;
export declare function formatReference(): string;
export declare function systemPrompt(): string;
export declare function userMessage(input: { text: string; existingDefinition?: unknown }): string;
export declare function repairMessage(problems: Array<{ path: string; message: string }>): string;

export type Envelope = {
  definitionJson: string;
  summary: string;
  assumptions: Array<{ phrase: string; interpretedAs: string; path: string }>;
  questions: Array<{ question: string; choices: Array<{ label: string; patchJson: string }> }>;
  unsupported: string[];
};
