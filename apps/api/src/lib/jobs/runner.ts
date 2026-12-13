// Runs one background job at a time per job name, across every server
// instance. A job that is already running elsewhere is skipped, not queued:
// all jobs are written to be idempotent and to catch up on their next run.

import type { PoolClient } from "pg";
import { getJobPool } from "../market-data-store";

export type JobContext = {
  /** A dedicated connection; jobs must use it rather than getPool(). */
  db: Pick<PoolClient, "query">;
  now: Date;
  log: (message: string) => void;
};

export type JobDefinition = {
  name: string;
  description: string;
  run(context: JobContext): Promise<Record<string, unknown>>;
};

export type JobOutcome =
  | { job: string; status: "succeeded"; summary: Record<string, unknown>; durationMs: number }
  | { job: string; status: "skipped"; reason: string }
  | { job: string; status: "failed"; error: string; durationMs: number };

type Connect = () => Promise<Pick<PoolClient, "query" | "release">>;

export async function runJob(
  job: JobDefinition,
  { trigger = "cron", now = () => new Date(), connect = () => getJobPool().connect() as Promise<PoolClient> }:
    { trigger?: string; now?: () => Date; connect?: Connect } = {},
): Promise<JobOutcome> {
  const client = await connect();
  try {
    // hashtext gives a stable 32-bit lock key per job name.
    const lock = await client.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock(hashtext($1)) AS locked",
      [`job:${job.name}`],
    );
    if (!lock.rows[0]?.locked) {
      return { job: job.name, status: "skipped", reason: "Already running on another instance." };
    }

    const started = now();
    const run = await client.query<{ id: string }>(
      "INSERT INTO job_runs (job, status, trigger) VALUES ($1, 'running', $2) RETURNING id",
      [job.name, trigger],
    );
    const runId = run.rows[0].id;
    const lines: string[] = [];

    try {
      const summary = await job.run({ db: client, now: started, log: (line) => lines.push(line) });
      const durationMs = now().getTime() - started.getTime();
      await client.query(
        "UPDATE job_runs SET status = 'succeeded', summary = $2, finished_at = now() WHERE id = $1",
        [runId, { ...summary, log: lines.slice(-50) }],
      );
      return { job: job.name, status: "succeeded", summary, durationMs };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const durationMs = now().getTime() - started.getTime();
      await client.query(
        "UPDATE job_runs SET status = 'failed', error = $2, summary = $3, finished_at = now() WHERE id = $1",
        [runId, message.slice(0, 2000), { log: lines.slice(-50) }],
      );
      return { job: job.name, status: "failed", error: message, durationMs };
    } finally {
      await client.query("SELECT pg_advisory_unlock(hashtext($1))", [`job:${job.name}`]);
    }
  } finally {
    client.release();
  }
}
