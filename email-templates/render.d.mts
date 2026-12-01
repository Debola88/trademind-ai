export declare function escapeHtml(value: unknown): string;
export declare function parseTemplate(source: string): unknown;
export declare function renderTemplate(source: string, variables: Record<string, unknown>, options?: { html?: boolean }): string;
export declare function templateVariables(source: string): string[];
