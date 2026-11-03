// Client-side checks for password forms. They give instant feedback; the server
// repeats every check (account-store.ts) and is the one that counts.

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 256;

/** A message to show under the form, or null when the two fields are acceptable. */
export function passwordFormProblem(password: string, confirmation: string, email?: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password.length > MAX_PASSWORD_LENGTH) return `Use at most ${MAX_PASSWORD_LENGTH} characters.`;
  if (email && password.toLowerCase() === email.trim().toLowerCase()) {
    return "Your password cannot be your email address.";
  }
  if (password !== confirmation) return "The two passwords do not match.";
  return null;
}

/** The token from a link such as /reset-password?token=..., or null when absent. */
export function tokenFromSearch(search: string): string | null {
  const token = new URLSearchParams(search).get("token");
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}
