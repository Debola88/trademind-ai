import { NextResponse, type NextRequest } from "next/server";
import { getJob } from "@trademind/api/lib/jobs/registry";
import { runJob } from "@trademind/api/lib/jobs/runner";
import { setTestVerifier } from "@trademind/api/lib/strategy-runner/drift-check";
import { hasCronAuthorization } from "../../../../lib/server/http";
import { verifyDepsOn, verifyRun } from "../../../../lib/server/verified-test";

// The drift pause compares live trades with CorraTrade's own re-run of each
// strategy's test; the test runner lives in this app, so it is handed over here.
setTestVerifier((runId, { timeLimitMs, db }) => verifyRun(runId, verifyDepsOn(db), { timeLimitMs }));

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Context = { params: Promise<{ name: string }> };

async function handle(request: NextRequest, context: Context, trigger: string) {
  if (!hasCronAuthorization(request)) {
    return NextResponse.json({ error: "A valid job bearer token is required." }, { status: 401 });
  }
  const { name } = await context.params;
  const job = getJob(name);
  if (!job) return NextResponse.json({ error: `No job named "${name}".` }, { status: 404 });

  const outcome = await runJob(job, { trigger });
  const status = outcome.status === "failed" ? 500 : 200;
  return NextResponse.json(outcome, { status });
}

// Vercel Cron calls GET; the GitHub Actions workflow and manual runs use POST.
export function GET(request: NextRequest, context: Context) {
  return handle(request, context, "cron");
}

export function POST(request: NextRequest, context: Context) {
  return handle(request, context, request.headers.get("x-job-trigger") ?? "manual");
}
