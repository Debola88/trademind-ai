// The "are you human" check on sign-up and password reset, by Cloudflare
// Turnstile. It is on when TURNSTILE_SECRET_KEY is set (and the page has
// NEXT_PUBLIC_TURNSTILE_SITE_KEY); without the key, as in local development,
// every request passes. If Cloudflare cannot be reached the request is refused,
// so an outage cannot be used to slip past the check.

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export const botCheckEnabled = () => Boolean(process.env.TURNSTILE_SECRET_KEY);

export async function verifyHuman(token: unknown, ip: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return true;
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) return false;
  const form = new URLSearchParams({ secret, response: token });
  if (ip && ip !== "unknown") form.set("remoteip", ip);
  try {
    const response = await fetcher(VERIFY_URL, { method: "POST", body: form, signal: AbortSignal.timeout(5000) });
    const result = (await response.json()) as { success?: boolean };
    return result.success === true;
  } catch (error) {
    console.error("The bot check could not be completed.", error);
    return false;
  }
}
