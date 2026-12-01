import type { CompiledTemplate, TemplateMeta } from "@trademind/email-templates";

export type { CompiledTemplate, TemplateMeta };
export declare class TemplateError extends Error {}
export declare const TEMPLATE_IDS: readonly string[];
export declare function getTemplate(id: string): CompiledTemplate | null;
export declare function sampleVariables(id: string): Record<string, unknown>;

export type EmailGlobals = {
  brandName: string;
  siteUrl: string;
  recipientEmail: string;
  preferencesUrl: string;
  unsubscribeUrl: string | null;
  year?: number;
};

export declare function renderEmail(
  id: string,
  variables: Record<string, unknown>,
  globals: EmailGlobals,
): { category: TemplateMeta["category"]; subject: string; preheader: string; html: string; text: string };
