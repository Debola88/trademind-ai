import { getPool } from "./market-data-store";

/** Adds an address to the waitlist. Returns whether it was new; asking twice is not an error. */
export async function joinWaitlist(email: string): Promise<boolean> {
  const result = await getPool().query(
    "INSERT INTO waitlist_entries (email) VALUES ($1) ON CONFLICT (email) DO NOTHING",
    [email],
  );
  return (result.rowCount ?? 0) > 0;
}
