import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../lib/server/admin-route";
import { adminBellFlow } from "../../../../lib/server/notification-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A bell notification from the team to everyone or a segment. Previews change nothing; sends are audited. */
export function POST(request: NextRequest) {
  return adminRoute(
    request,
    "comms.send",
    async (user, body) => {
      const result = await adminBellFlow(user, body);
      const input = (body ?? {}) as { action?: unknown; title?: unknown; segment?: unknown; category?: unknown };
      if (input.action !== "send" || result.status >= 300) return result;
      return { ...result, audit: { action: "notification.team_send", target: (result.body as { sendId: string }).sendId, detail: { title: input.title, category: input.category, segment: input.segment ?? {}, sent: (result.body as { sent: number }).sent } } };
    },
    { unavailable: "The notification could not be sent.", readBody: true },
  );
}
