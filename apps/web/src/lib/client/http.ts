/** An API error the page can show as-is, with the server's machine-readable code when given. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly body?: unknown) {
    super(message);
    this.name = "ApiError";
  }
}

/** fetch for this app's JSON API: same-origin, never cached, errors as ApiError. */
export async function apiCall<T>(path: string, init?: { method?: string; body?: unknown; signal?: AbortSignal }): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: init?.method ?? "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: init?.body === undefined ? undefined : { "content-type": "application/json" },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      signal: init?.signal,
    });
  } catch (error) {
    // A cancelled request (the user kept typing) is not a connection problem.
    if (init?.signal?.aborted) throw error;
    throw new ApiError("Could not reach the server. Check your connection and try again.", 0);
  }
  const body = (await response.json().catch(() => null)) as (T & { error?: string; code?: string }) | null;
  if (!response.ok) {
    throw new ApiError(body?.error ?? `The request failed (HTTP ${response.status}).`, response.status, body?.code, body);
  }
  return body as T;
}
