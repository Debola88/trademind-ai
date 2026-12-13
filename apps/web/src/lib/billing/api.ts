import type { BillingView } from "./format";

// Browser-side calls to the billing API. Failures carry the server's own message.

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: "same-origin",
      cache: "no-store",
      ...init,
      headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    });
  } catch {
    throw new Error("Could not reach the server. Check your connection and try again.");
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      body && typeof body === "object" && "error" in body && typeof (body as { error: unknown }).error === "string"
        ? (body as { error: string }).error
        : `The request failed (HTTP ${response.status}).`;
    throw new Error(message);
  }
  return body as T;
}

export const billingApi = {
  get: () => call<BillingView>("/api/billing"),
  checkout: (provider: "stripe" | "paystack", interval: "month" | "year" = "month") =>
    call<{ url: string }>("/api/billing/checkout", { method: "POST", body: JSON.stringify({ provider, interval }) }),
  portal: () => call<{ url: string }>("/api/billing/portal", { method: "POST" }),
  cancel: () => call<{ message?: string }>("/api/billing/cancel", { method: "POST" }),
};
