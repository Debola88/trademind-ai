export type TemplateMeta = {
  category: "transactional" | "trade_alerts" | "product_updates" | "marketing" | "community_digest";
  description: string;
  preheader?: string;
  layout?: boolean;
  variables: Record<string, { required: boolean; sample: unknown; description: string }>;
};
export type CompiledTemplate = { meta: TemplateMeta; subject: string; html: string; text: string };
export declare const LAYOUT: { html: string; text: string };
export declare const TEMPLATES: Record<string, CompiledTemplate>;
