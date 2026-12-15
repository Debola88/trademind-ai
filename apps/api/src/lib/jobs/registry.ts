// The list of background jobs. Each later feature registers its job here
// (strategy runner, order reconciliation, approval expiry, email outbox), so
// this file is the one place to see everything that runs on a schedule.

import type { JobDefinition } from "./runner";
import { pauseDriftedStrategies } from "../strategy-runner/drift-check";
import { notify } from "../mail/notifications";
import { runDeployments } from "../strategy-runner/run";
import { pausePlanBlockedDeployments } from "../strategy-runner/plan-check";
import { limitAccountsToPlan } from "../strategy-runner/plan-limits";
import { sendQueuedEmails } from "../mail/outbox";
import { sendQueuedTelegram } from "../telegram/send";
import { sendWeeklySummaries } from "../mail/weekly-summary";
import { expireApprovals, reconcileOpenOrders } from "../execution/service";
import { runDailyAdmin } from "../admin/daily";
import { sealAll } from "../record/store";
import { reconcileAllTeams } from "../team/store";
import { cleanupManagedAccounts } from "../brokers/metaapi-managed";

const jobs: JobDefinition[] = [
  {
    name: "run-strategies",
    description: "Evaluates every active user strategy on the newest closed candles (signals, paper fills, exits), then pauses any whose live results drifted far below their test.",
    async run({ db, now, log }) {
      const jobStarted = Date.now();
      // First: Pro-only presets whose owner is no longer on Pro open nothing new.
      const planPaused = await pausePlanBlockedDeployments(db);
      // Then whatever no longer fits the plan (a trial ended, say): locked strategies, extra runs, live accounts, MetaTrader.
      const planLimited = await limitAccountsToPlan(db);
      // Team seats that were not renewed: the newest members stop sharing the plan.
      const teams = await reconcileAllTeams(db).catch((error: unknown) => (log(`Team seats could not be checked: ${String(error)}`), { owners: 0, changed: 0 }));
      const summary = await runDeployments({ db, now });
      for (const error of summary.errors) log(`${error.deploymentId} ${error.symbol}: ${error.error}`);
      // The route allows 60 seconds: verifying tests may use what is left of the first 40.
      const drift = await pauseDriftedStrategies(db, { notify, budgetMs: 40_000 - (Date.now() - jobStarted) });
      return {
        pausedForDrift: drift.paused,
        pausedForPlan: planPaused.paused,
        pausedForPlanLimits: planLimited.pausedDeployments,
        teamSeatChanges: teams.changed,
        metatraderRemoved: planLimited.removedConnections,
        testsVerified: drift.verifiedNow,
        testsStillUnverified: drift.unverified,
        deployments: summary.deployments,
        evaluated: summary.evaluated,
        signals: summary.signals,
        tradesOpened: summary.tradesOpened,
        tradesClosed: summary.tradesClosed,
        skipped: summary.skipped.length,
        errors: summary.errors.length,
      };
    },
  },
  {
    name: "reconcile-orders",
    description: "Records broker positions that closed at the broker (stop, target or by hand).",
    async run({ db }) {
      return reconcileOpenOrders(db);
    },
  },
  {
    name: "seal-track-record",
    description: "Seals what each deployment did (signals, trades, pauses) into its hash-chained track record. Runs after the orders are reconciled.",
    async run({ log }) {
      // Uses its own connection: each deployment is sealed in a transaction of its own.
      const result = await sealAll();
      for (const error of result.errors) log(`Could not seal ${error}`);
      return { deployments: result.deployments, entriesSealed: result.entries, errors: result.errors.length };
    },
  },
  {
    name: "expire-approvals",
    description: "Expires orders still waiting for approval after their entry window.",
    async run({ db, now }) {
      return expireApprovals(db, now);
    },
  },
  {
    name: "cleanup-metaapi-accounts",
    description: "Deletes MetaTrader accounts CorraTrade added at MetaApi that are no longer used (never connected within the hour, disconnected, or their trader deleted), so they stop costing money.",
    async run({ db }) {
      return cleanupManagedAccounts(db);
    },
  },
  {
    name: "send-emails",
    description: "Sends queued emails through Resend, retrying failures with backoff.",
    async run({ db, now }) {
      return sendQueuedEmails({ db, now });
    },
  },
  {
    name: "send-telegram",
    description: "Retries Telegram alerts that could not be sent at once.",
    async run({ db }) {
      return sendQueuedTelegram({ db });
    },
  },
  {
    name: "weekly-summary",
    description: "Sends last week's results (Monday to Monday, UTC) to users who closed trades. Once per user per week.",
    async run({ db, now }) {
      return sendWeeklySummaries({ db, now });
    },
  },
  {
    name: "daily-admin",
    description: "Once a day: saves the admin console's headline numbers (users, activity, MRR per currency) and reminds people whose free Pro ends within 3 days.",
    async run({ db, now }) {
      return runDailyAdmin({ db, now });
    },
  },
  {
    name: "prune-job-runs",
    description: "Deletes job history older than 30 days.",
    async run({ db }) {
      const result = await db.query("DELETE FROM job_runs WHERE started_at < now() - interval '30 days'");
      return { deleted: result.rowCount ?? 0 };
    },
  },
];

export function listJobs(): readonly JobDefinition[] {
  return jobs;
}

export function getJob(name: string): JobDefinition | null {
  return jobs.find((job) => job.name === name) ?? null;
}
