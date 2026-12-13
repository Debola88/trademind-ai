import { type NextRequest } from "next/server";
import { verifyStrategiesBatchFlow } from "../../../../../lib/server/admin-flows";
import { adminRoute } from "../../../../../lib/server/admin-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Tests are run again on the server until about 15 seconds have passed (the last may take up to 40).
export const maxDuration = 60;

/** Verifies the newest unverified tests; answers { verified, failed, remaining }. */
export async function POST(request: NextRequest) {
  return adminRoute(request, "strategies.view", () => verifyStrategiesBatchFlow(), { unavailable: "Tests could not be verified right now." });
}
