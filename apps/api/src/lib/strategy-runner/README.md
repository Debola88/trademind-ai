# Strategy runner

Runs users' own strategies live. A **deployment** is a saved strategy running
on up to four markets, in `signals` mode (show entries) or `paper` mode
(simulate trades in the user's paper account).

| File | Purpose |
|---|---|
| `deployments-store.ts` | Activate, pause, resume, stop, publish new rules, change markets or mode; signal and performance queries. |
| `run.ts` | The `run-strategies` job: evaluates every running deployment on the newest closed candles. |
| `../../../../../packages/shared/src/strategy-runner/live.mjs` | Pure live logic: newest closed candle, paper entry planning, exit walking, P&L. |
| `../../../../../packages/shared/src/backtest/trade-exit.mjs` | The exit rules, shared with the backtest engine. |

## How a run works

The job is triggered after every market-data refresh (`apps/api/scripts/refresh-market-data.mjs`
→ `POST /api/jobs/run-strategies`) and holds a lock so runs never overlap.

For each deployment and market:

1. **Exits first.** Open paper trades are walked through every candle closed
   since the last run, using `exitForCandle`: stop, target, rule exit, time stop,
   weekend close, in that order, exactly as the backtest does.
2. **Then entries.** The newest closed candle is evaluated with the same
   compiled strategy as the tester. Every rule must be true on that candle at
   once; a cross counts only on the candle it happens (compared with the
   previous entry candle, even for longer-timeframe series), so nothing that
   happened earlier can complete a later entry. A signal is inserted once (unique on
   deployment, market and candle), so retries never double up.
3. In paper mode the trade fills at the live mid price plus quoted spread and
   slippage on both sides (the engine's costs), after re-checking the levels
   and minimum reward-to-risk at that price, sized by the strategy's risk
   percent of the deployment's paper balance.

## Invariants

- A deployment runs one fixed version (`tester_strategy_versions`). Editing the
  saved strategy changes nothing until the user publishes; the change is logged
  in `deployment_events`. Open trades keep the rules they were opened with.
- A market is in at most one of a user's running deployments.
- Nothing is traded on a candle that closed more than one candle ago, on a
  closed market, or on an out-of-date quote; those signals are recorded as
  `SKIPPED` with the reason.
- Paused and stopped deployments still manage their open trades to an exit;
  they never open new ones.
- User signals live in `strategy_signals`, not `signal_log`, which is reserved
  for the platform's own forward-test evidence.
- AI explanations (`POST /api/signals/:id/review`) are stored on the signal for
  the user to read and are never read by the runner.
