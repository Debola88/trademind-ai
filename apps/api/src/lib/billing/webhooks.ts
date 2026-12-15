import { parsePaystackEvent, verifyPaystackSignature } from "./paystack";
import { parseStripeEvent, verifyStripeSignature } from "./stripe";
import { applyBillingEvent, type ApplyResult } from "./store";
import type { ParsedBillingEvent, Provider } from "./types";

// Webhook handling as plain functions of (raw body, signature, settings), so
// the checks and the answers can be tested without a server or a database.
//
// The answers matter because providers retry on failure:
//  - 400: the delivery is not genuine or not readable; retrying would not help.
//  - 503: this deployment has no secret for the provider; it cannot judge.
//  - 500: our side failed (for example the database); the provider should retry.
//  - 200: handled, or deliberately ignored (an event we do not act on, a repeat,
//    or a subscription that belongs to nobody we know).

export type WebhookResult = { status: number; body: Record<string, unknown> };

export type WebhookDeps = {
  apply: (provider: Provider, event: ParsedBillingEvent) => Promise<ApplyResult>;
  logError: (message: string, error: unknown) => void;
  nowMs: () => number;
};

export const realWebhookDeps: WebhookDeps = {
  apply: (provider, event) => applyBillingEvent(provider, event),
  logError: (message, error) => console.error(message, error),
  nowMs: () => Date.now(),
};

const notConfigured = (provider: string): WebhookResult => ({
  status: 503,
  body: { error: `${provider} webhooks are not configured on this server.` },
});
const invalidSignature = (): WebhookResult => ({ status: 400, body: { error: "The signature is not valid." } });
const unreadable = (): WebhookResult => ({ status: 400, body: { error: "The event could not be read." } });

async function finish(provider: Provider, event: ParsedBillingEvent, deps: WebhookDeps): Promise<WebhookResult> {
  try {
    const result = await deps.apply(provider, event);
    return { status: 200, body: { received: true, result } };
  } catch (error) {
    deps.logError(`Could not apply a ${provider} billing event (${event.type}).`, error);
    return { status: 500, body: { error: "The event could not be processed. Please retry." } };
  }
}

export async function handleStripeWebhook(
  rawBody: string,
  signature: string | null,
  settings: { webhookSecret?: string },
  deps: WebhookDeps = realWebhookDeps,
): Promise<WebhookResult> {
  if (!settings.webhookSecret) return notConfigured("Stripe");
  if (!verifyStripeSignature(rawBody, signature, settings.webhookSecret, deps.nowMs())) return invalidSignature();
  let event: unknown;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return unreadable();
  }
  const parsed = parseStripeEvent(event);
  return parsed ? finish("stripe", parsed, deps) : unreadable();
}

export async function handlePaystackWebhook(
  rawBody: string,
  signature: string | null,
  settings: { secretKey?: string; planCode?: string | string[]; seatPlanCode?: string },
  deps: WebhookDeps = realWebhookDeps,
): Promise<WebhookResult> {
  if (!settings.secretKey || !settings.planCode || settings.planCode.length === 0) return notConfigured("Paystack");
  if (!verifyPaystackSignature(rawBody, signature, settings.secretKey)) return invalidSignature();
  const parsed = parsePaystackEvent(rawBody, settings.planCode, settings.seatPlanCode);
  return parsed ? finish("paystack", parsed, deps) : unreadable();
}
