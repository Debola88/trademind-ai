// Reads the rows pasted into "Create accounts from a list".

export type BulkRow = { email: string; username: string; displayName?: string; country?: string; plan?: string; until?: string };

const COLUMNS = ["email", "username", "displayname", "country", "plan", "until"] as const;

/** "2027-01-31" becomes the end of that day (UTC); anything unreadable is passed on so the server refuses that row. */
function endOfDay(value: string) {
  if (value.toLowerCase() === "none") return "none";
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T23:59:59Z` : value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : value;
}

/** Reads pasted CSV (or tab-separated rows copied from a spreadsheet). A header row is optional. */
export function parseRows(text: string): BulkRow[] {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length === 0) return [];
  const split = (line: string) => line.split(line.includes("\t") ? "\t" : ",").map((cell) => cell.trim().replace(/^"|"$/g, ""));
  const first = split(lines[0]).map((cell) => cell.toLowerCase().replace(/\s+/g, ""));
  const hasHeader = first.includes("email");
  const order = hasHeader ? first : [...COLUMNS];
  return (hasHeader ? lines.slice(1) : lines).map((line) => {
    const cells = split(line);
    const value = (name: string) => {
      const index = order.indexOf(name);
      return index >= 0 ? cells[index] ?? "" : "";
    };
    const until = value("until");
    return {
      email: value("email"),
      username: value("username").replace(/^@/, "").toLowerCase(),
      displayName: value("displayname") || undefined,
      country: value("country") || undefined,
      plan: (value("plan") || "free").toLowerCase(),
      until: until ? endOfDay(until) : undefined,
    };
  });
}
