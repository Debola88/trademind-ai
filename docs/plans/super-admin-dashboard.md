# Plan: CorraTrade admin console (v2)

## Context

The owner wants one place to see and run everything in CorraTrade:
- every user, with the ability to create accounts (Free, Pro, or Pro free until a date) with a username already set, so new people can use the community at once;
- every saved strategy in one table, sortable by owner, win rate and more, with the ability to open it;
- the money, analysed without a data analyst;
- everything else a superadmin needs, plus the features the main app is missing.

Today there are only `/admin/emails` and `/admin/audit`.

A first draft (`docs/plans/super-admin-dashboard.md`) was reviewed against the code. This v2 replaces it and fixes these problems:

1. **Roles would break.** `role === "admin"` is hard-coded in 5 places (`apps/api/src/lib/auth.ts:12`, `entitlements.ts:9`, `community/store.ts:45`, `community-flows.ts:173`, `lib/server/http.ts:61`), and the database only allows `user`/`admin` (migration 009). New roles need one permission module first.
2. **Free Pro until a date needs no nightly job.** A user's plan is computed live in `sessionUserSql()` (`auth.ts:97`), the same way the trial is. Adding `comp_pro_until > now()` there makes it expire on its own.
3. **Active-user history is impossible from `last_seen_at`** (it only holds the latest visit). Also, the heartbeat only runs when the community is switched on (`app-shell.tsx`, `usePresenceHeartbeat(features?.community)`). `user_events` only records users who consented, so it can't measure everyone.
4. **There is no money data yet.** Billing is off, the webhooks only handle subscription status, and prices live in Stripe/Paystack. Payments must be recorded **before** billing goes live.
5. **"View as user" (signing in as someone) is dropped.** Read-only user pages give the same insight without the security risk.
6. **Admin-created accounts never accepted the Terms.** The existing `TermsGate` already makes them accept at first sign-in, which keeps consent valid.
7. **Too big for one go.** Split into four releases; the first delivers what the owner asked for.

**Owner's decisions (2026-12-07):**
- Staff are coming soon. Access is **per person, per sidebar tab** (with view vs action levels), not fixed roles. Presets only speed up ticking the boxes. Built in release 1.
- Money is shown per currency (₦ and $), never mixed. A combined total appears only as a marked estimate.
- Admins see full strategy rules, and every view is logged.
- Free Pro asks for an end date each time (30 days suggested; "no end date" is allowed).

**House rules:** no commits or branches (the owner commits). Every write is audited. Passwords, broker credentials and authenticator secrets are never shown to anyone.

## Staff access: per-person tab permissions (release 1, first)

Access is not fixed roles. The superadmin chooses, **for each staff member, which sidebar tabs they can open, and within a tab whether they can only view or also act.** Presets make it quick; every box stays editable.

**Account types** (`auth_users.role`, migration 027): `user` | `staff` | `superadmin`.
- Existing `admin` accounts become `superadmin`.
- `staff` with no permissions sees nothing in the console.
- The superadmin has every permission implicitly.

**Permission catalogue** (`packages/shared/src/permissions.mjs` + `.d.mts`: one fixed list, the only place access is interpreted). Each tab has a `view` permission that shows it in the sidebar, plus optional action permissions inside it:

| Sidebar tab | View | Actions that can be granted separately |
|---|---|---|
| Overview | `overview.view` | – |
| Users | `users.view` | `users.support` (reset password, resend confirmation, sign out everywhere, set username, notes); `users.disable`; `users.create`; `users.plans` (grant Pro / free Pro / trials) |
| Strategies | `strategies.view` (rules; each view logged) | `strategies.copy` |
| Trading | `trading.view` | `trading.pause` (pause a user's strategy) |
| Money | `money.view` | `money.export` |
| Community | `community.view` | `community.moderate` (reports, delete, mute, ban); `community.channels` |
| Communications | `comms.view` | `comms.send` (broadcasts, banner) |
| System | `system.view` | – |
| Audit log | `audit.view` | – |

**Superadmin only, never grantable:** the Staff tab (grant and remove access), Settings, deleting accounts, global broker pause.

**Rules:**
- An action permission requires its tab's `view` permission (the editor ticks it automatically).
- The community "moderator" badge comes from `community.moderate`, so a moderator is simply staff with only the Community tab.

**Storage (migration 027):**
- `staff_permissions (user_id, permission, granted_by, granted_at)`, primary key `(user_id, permission)`, `permission` checked against the catalogue.
- `staff_presets (name, permissions text[])`, seeded with **Support** (Users view + support, Strategies view), **Moderator** (Community view + moderate), **Analyst** (Overview, Money view, Strategies view), **Operations** (Users, Trading, System). The superadmin can edit presets or add new ones.
- `auth_sessions.step_up_at timestamptz`.

**How it is enforced:**
- The session user (`sessionUserSql`, `auth.ts:97`) also loads the person's permission list (an array aggregate; staff and superadmin only), so a change takes effect on their next request, with no re-login.
- `AuthUser` gets `role: "user" | "staff" | "superadmin"` and `permissions: string[]`.
- `can(user, permission)` replaces the 5 hard-coded `role === "admin"` checks:
  - `getEntitlements`: unlimited limits for the superadmin, and for staff who hold `users.plans`;
  - `isModerator` → `can(user, "community.moderate")`;
  - reports → `community.moderate`;
  - `adminRefusal` → `staffRefusal(user, permission)`. Any staff needs two-step sign-in (as today) plus the permission. Missing permission → 403 with "Ask the owner for access to <tab>".
- The sidebar shows only the tabs the person holds. Every page and API checks on the server too, so hiding a tab is never the protection.

**Step-up:** granting or removing access, deleting, global pause and money export ask for the authenticator code again. This reuses `verifySecondFactor()` (`apps/api/src/lib/two-factor/store.ts:105`), stamps `step_up_at`, and is valid for 10 minutes.

**Staff tab (superadmin):**
- A list of staff with the tabs each can open.
- **Add staff:** pick an existing user or create an account (see Create account). Choose a preset, then adjust a checkbox grid (rows = tabs; columns = View and each action).
- Remove access (they become a normal `user`).
- **"What can they see":** a preview of their sidebar.
- Every grant and removal goes to the audit log with before/after.
- The last superadmin cannot be demoted or deactivated (extends the "last admin" lock in `deactivateAccount`).

## Console shell (release 1)

- `apps/web/src/app/admin/layout.tsx`: the admin layout and navigation. Menu entries are shown per permission, and every page also checks on the server, so hiding a link is never the protection.
- `apps/web/src/lib/server/admin-route.ts`: `adminRoute(request, permission, run, { stepUp?, audit? })`, modelled on `userRoute()` (`lib/server/route.ts`). It checks the session, staff role, two-step sign-in and permission; runs reads in a read-only transaction; and records writes with before/after values through `recordAdminAction()`.
- `apps/web/src/components/admin/admin-table.tsx`: one reusable table. Sorting, filters, search and paging live in the URL and are done on the server. Sortable columns are whitelisted in SQL, never interpolated from input. CSV export. Built on the existing `StackTable` (`components/ui/stack-table.tsx`).
- Move `/admin/emails` and `/admin/audit` into the new shell.

## Release 1: what the owner asked for

### Overview
Users (total, new today/7d/30d), active users (daily/weekly/monthly), Free/Pro/trial/free-Pro counts, tests run, strategies saved, strategies running (signals/paper/broker), broker orders today, open reports.

An **attention** list: failed jobs (`job_runs`), stale market data (`market_candle_syncs`), broken broker connections, open reports, free Pro ending in 3 days.

### Activity tracking (so the numbers above have history)
- **Migration 027:** new table `user_activity_days (user_id, day)` with `PRIMARY KEY (user_id, day)`.
- **Recording:** `touchPresence()` (`community/store.ts`) also upserts today's row. That's one cheap write per user per day; it is not behaviour tracking and needs no consent.
- **Heartbeat:** runs for every signed-in user, not only when the community is on. Who can *see* online status stays a community rule.

### Users
- **Table**, sortable by: email, username, plan (Free / Pro / trial / free Pro until date), role, status (active, unconfirmed, deactivated, disabled, banned), country, joined, last seen, strategies, tests this month, running strategies, broker connected. Search by email or username. CSV export.
- **User page (read-only overview):** profile, plan history, strategies, test runs, deployments, paper and broker trades with results, community activity and reports, consents, devices (hashed only), notes, and the admin actions taken on this account.
- **Actions** (by permission), reusing existing code where it exists:
  - Grant Pro: permanent, or free until a date.
  - Extend or end a trial.
  - Set or change the username: `checkUsername` / `setProfile` (`community/store.ts`).
  - Send a password reset: `issueToken(…, "reset_password")` + email.
  - Resend confirmation.
  - Sign out everywhere: delete from `auth_sessions`.
  - Disable / re-enable: `is_active` without `deactivated_at`, which already reads as "disabled" (`inactiveReason`).
  - Community mute or ban.
  - Add an internal note.
- **Migration 027:** new `admin_notes` table.

### Create account (`users.create`)
- **Form:** email, display name, username (live "already exists" check, the `UsernameField` component), plan (Free / Pro / free Pro until a date, 30 days suggested; only with `users.plans`), country. For the superadmin only: "make this person staff", with a preset and the tab checkbox grid.
- **Server:**
  - Insert into `auth_users` with `email_verified_at = now()`, an unusable password hash, the username, and `comp_pro_until`.
  - Issue a single-use **"set your password"** link (new token purpose `set_password`, 7 days; migration 027 extends the token purpose check).
  - Send the new email template `account-invite` (`email-templates/templates/`).
  - The admin never knows the password.
  - At first sign-in the existing `TermsGate` asks them to accept the Terms.
- **Free Pro:**
  - **Migration 027:** add `auth_users.comp_pro_until timestamptz`.
  - `sessionUserSql()` becomes `… OR users.comp_pro_until > now() …`, so it expires by itself.
  - A notice 3 days before the end comes from the existing jobs route.

### Strategies (every saved strategy)
- **Query** `admin_strategy_overview` (a SQL view in migration 027). One row per `tester_strategies` row:
  - owner username/email, name, entry timeframe, created, last edited;
  - the **latest completed test of its current rules** (matched on `definition_hash`, `tester_strategy_versions`), read from `tester_runs.report`: trade count, win %, average R with its 95% range, profit factor, go-live gate;
  - an **"edited since last test"** flag when the working copy differs from what was tested;
  - live results from `strategy_signals`, `paper_trades` and `order_intents` via the version ids: running deployments, live trades, live win %, live average R.
- **Table:** sortable by owner, name, win %, average R, profit factor, trades, gate, live results, last edited. Filters: owner, timeframe, gate passed, minimum trades, running.
- **Honest ranking:** the default sort is average R among strategies with at least 30 test trades. Smaller samples are greyed out and labelled, because win % alone rewards 5-for-5 strategies.
- **Strategy page:**
  - the plain-English summary (`describeStrategy`, `lib/builder/definition.ts`) and a read-only builder;
  - every version with what changed;
  - every test run with its full report (reuse `components/tester/report-view.tsx`);
  - deployments, signals and trades;
  - test-vs-live comparison.
  - Opening it records a `strategy.view` entry in the audit log (one per admin, per strategy, per day).
- **Actions:** copy to my strategies (`createStrategy`), then test it in the tester on the admin's own allowance. The owner's records are never touched.

### Legal (ships with release 1)
- Terms and Privacy: staff can view account data, including strategy rules, for support, safety and moderation, and every view is logged.
- Raise `TERMS_VERSION`/`PRIVACY_VERSION` with a `LEGAL_CHANGES` note, so existing users see the change (`packages/shared/src/brand.mjs`).

## Release 2: money (record first, then analyse)

**Recording (must ship before `NEXT_PUBLIC_BILLING_ENABLED=true`):**
- **Migration 028:** `billing_subscriptions` gets `price_amount` (minor units), `currency`, `interval`, captured from the webhook payload (Stripe subscription item price; Paystack plan amount/currency).
- **Migration 028:** new `billing_payments` ledger: provider, provider payment id (unique), user, subscription, amount, currency, status `paid | failed | refunded`, occurred_at.
- **Webhook events added:**
  - Stripe: `invoice.paid`, `invoice.payment_failed`, `charge.refunded`.
  - Paystack: `charge.success`, `invoice.payment_failed`, `refund.processed`.
  - Idempotent through the existing `billing_events` record (`apps/api/src/lib/billing/webhooks.ts`).
- **Backfill script:** pulls past payments from each provider; read-only by default, `--apply` to write.

**Analysis (`money.view`), every figure per currency:**
- **MRR:** sum of monthly-normalised `price_amount` of entitled, non-trial subscriptions. ARR = 12 × MRR.
- **Cash revenue:** paid minus refunded in the period.
- **MRR movement per month:** new, churned, reactivated, net.
- **Subscriber churn %:** subscriptions ended in the month ÷ active at its start.
- **ARPU:** MRR ÷ paying users.
- **Trial → paid %:** trials started in a month that paid within 30 days.
- **Cohort retention table:** month joined × months still paying.
- **Payments:** failed payments and how many recovered.
- **Coming up:** renewals due in 30 days (`current_period_end`), scheduled cancellations (`cancel_at_period_end`).
- **LTV estimate:** ARPU ÷ monthly churn, shown only after 3 months of data and labelled an estimate.
- **Not revenue:** trials and free Pro are counted separately.
- A combined ₦+$ total appears only as a marked estimate at the day's rate.

**Daily snapshot:** migration 028 adds `metrics_daily`, filled by a nightly job via the existing jobs route and `job_runs`, so charts load instantly and history survives deleted accounts.

**Ledger CSV export** (`money.export`, step-up) for the accountant.

## Release 3: running the platform
- **Trading:** deployments, signals and skip reasons, paper and broker orders, slippage (planned vs fill), connection health, users with the kill switch on. Pause a deployment (reuse the deployments-store pause).
- **Global broker pause (superadmin, step-up):** a `platform_settings` row checked in `handleBrokerSignal` and `submitIntent` (`apps/api/src/lib/execution/service.ts`).
- **Community:** report queue and history (moved from the side panel), muted/banned list, moderation log, channels (create, rename, archive, topic, read-only, order), post and pin announcements as the team.
- **Communications:** broadcast segments (plan, last seen, country, consent) on the existing broadcast; delivery and bounce stats; an in-app **announcement banner** (`announcements` table) shown in the app shell; bell notification to a segment.
- **Bulk create accounts from CSV:** same checks per row, plus a results report.

## Release 4: health, security, settings, and main-app gaps
- **System:** job runs and failures, data freshness per market, Tiingo/OANDA request use against limits, AI usage, failures and estimated cost (`nl_translations`), the feature flags in force.
- **Security:** failed sign-ins and lockouts, staff without two-step sign-in, suspicious signups and repeated trials (signup-guard tables).
- **Settings in the database (superadmin):** plan limits (today constants in `packages/shared/src/tester/entitlements.mjs`) and prices shown in the app, with history.
- **Main app:**
  1. Data export and self-service account deletion (the privacy policy promises deletion), plus admin delete with export first (superadmin, step-up).
  2. Payment receipts page from `billing_payments`.
  3. A help/feedback button that lands in an admin inbox.
  4. An onboarding checklist (username, first strategy, first test, practice broker), which also gives activation numbers.
  5. A status page fed by system health.

## Critical files
- **New:** `packages/shared/src/permissions.mjs`, `apps/web/src/app/admin/layout.tsx` and pages under `apps/web/src/app/admin/*`, `apps/web/src/app/api/admin/*`, `apps/web/src/lib/server/admin-route.ts`, `apps/web/src/components/admin/*`, `apps/api/src/lib/admin/*` (users, strategies, metrics queries), migrations `027_admin_console.sql`, `028_billing_ledger.sql`, email template `account-invite`.
- **Changed:**
  - `apps/api/src/lib/auth.ts` (roles, `sessionUserSql` free Pro);
  - `apps/api/src/lib/entitlements.ts`;
  - `apps/api/src/lib/community/store.ts` (moderator check, activity days);
  - `apps/web/src/lib/server/http.ts` and `community-flows.ts` (permission checks);
  - `apps/web/src/components/shell/app-shell.tsx` (heartbeat for everyone);
  - `apps/api/src/lib/account-store.ts` (`set_password` token, last-superadmin lock);
  - `apps/api/src/lib/billing/{stripe,paystack,webhooks,store}.ts` (release 2);
  - Terms/Privacy pages and `brand.mjs` versions.

## Verification (each release)
1. **Permission test:** every admin API is checked against a staff member holding exactly its permission (allowed) and one holding everything except it (403). Also:
   - an action permission without its tab's view is refused at grant time;
   - staff without two-step sign-in are refused;
   - step-up actions are refused without a fresh code;
   - the never-grantable permissions are refused for any staff;
   - a revoked permission stops working on the next request.
2. **Unit tests:**
   - free Pro in `sessionUserSql` (active, then expired);
   - create account (username taken, reserved, set-password link single use, Terms prompt at first sign-in);
   - sort whitelist (unknown or injected column refused);
   - strategy overview (edited-since-test flag, small-sample greying);
   - money formulas against a fixture ledger in both currencies (MRR, churn, refunds, never mixing currencies).
3. **The 5 former `role === "admin"` sites** behave the same for the existing admin after the change (regression tests).
4. **Rolled-back transaction on the `.env.local` database:** apply migrations, create accounts, grant and expire free Pro, list strategies, compute metrics. Nothing kept.
5. **Click-through on the dev server** with the superadmin, a staff member given the Support preset, one given only Community → moderate, one given Money view without export, and a normal user. Check that each sidebar shows exactly the granted tabs, that typing a hidden tab's URL is refused, and that removing a tab takes effect on the next request without signing out.
6. `npm test`, `npm run lint`, `npx tsc --noEmit -p apps/web` clean.
7. Nothing committed; list changed files for the owner.
