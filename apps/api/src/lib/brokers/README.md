# Brokers and execution

| File | Purpose |
|---|---|
| `types.ts` | The `BrokerAdapter` contract every broker implements, `BrokerError` codes, sizing helpers. |
| `oanda.ts` | OANDA v20 REST, token auth. The reference adapter. |
| `metaapi.ts` | MetaTrader 4/5 through MetaApi (most retail FX brokers). |
| `metaapi-managed.ts` | MetaTrader by login: with `METAAPI_TOKEN` set, the site adds the trader's MT account to its own MetaApi (create → deploy → connected → connection), refuses repeated failing logins, and deletes accounts no longer used (`cleanup-metaapi-accounts`). Such connections store only `{ managed, region }`; the adapter reads the site token at call time. |
| `ctrader.ts`, `ctrader-oauth.ts` | cTrader Open API over WebSocket JSON. Traders use their own Open API app; the optional platform app adds OAuth sign-in. Expired access tokens are renewed with the refresh token and saved. |
| `ig.ts`, `capital.ts`, `dealing-session.ts` | IG and Capital.com, which share a session-and-confirm pattern. |
| `registry.ts` | The list of adapters and what the connect screen shows. |
| `directory.ts` | Brokers by name (Exness, HFM, IC Markets …), grouped for the connect screen, each mapped to the adapters that reach it, with the steps shown to the trader. Adding a MetaTrader or cTrader broker is one entry here, no new adapter. Cent accounts (USC) are refused by the MetaApi adapter, since orders are sized in a real currency. |
| `connections-store.ts` | Encrypted credentials, symbol maps, failure counts. |
| `resolve.ts` | Which registry markets an account offers, under which broker symbol. |
| `../execution/service.ts` | The order life cycle: approval, submission, rule exits, reconcile, kill switch. |
| `packages/shared/src/execution/plan.mjs` | Pure order sizing and the checks run at creation and again at submission. |

## Order life cycle

```
signal ─▶ pending_approval ─approve─▶ approved ─submit─▶ open ─▶ closed
              │ reject / expire          │ fail            ▲
              ▼                          ▼                 │ stop/target at the broker
          rejected / expired          failed          (reconcile job)
```

- **Approve each** (the default) notifies the user and waits until the end of the next candle.
  **Automatic** submits at once.
- Submission re-checks, with a fresh broker price: the kill switch, the approval window,
  live-trading requirements, the strategy's levels and minimum reward-to-risk, the
  per-strategy limits (risk, daily loss, open positions, leverage) and the balance.
- **One trade per strategy per market at a time**, as in the backtest and paper mode. A new signal is
  skipped while an order on that market is waiting for approval, approved, being placed or open; approving
  an older order is refused if another one opened meanwhile. Rules that stay true on the next candle do
  not stack a second copy of the same trade.
- Every order is a market order with the strategy's **stop attached** (and target if any).
- The broker manages the stop and target. The strategy runner closes positions for
  rule exits, time stops and weekend closes. The `reconcile-orders` job records any
  position that closed at the broker.
- Three failed orders in a row on one connection pause its strategies. An
  authentication failure marks the connection broken and emails the user.
- The kill switch pauses every broker strategy, cancels waiting orders and can close
  every open position.

## Live accounts

Allowed only with all of: `LIVE_EXECUTION_ENABLED=true`, the Pro plan, two-step
sign-in, the live trading agreement (consent `live_trading`) and a completed test of
the exact rules running. Practice accounts need only the completed test.

## Sizes and symbols

The execution service works in units of the underlying. Each adapter converts to
its broker's lots or contracts using the specification the broker reports
(OANDA unit precision, MetaTrader contract size and volume step, IG contract size,
Capital.com lot size, cTrader volume step), always rounding down. Broker symbols are
resolved when connecting (`symbol_map`) and can be corrected.

## Verifying a broker

Each adapter is tested against recorded request/response shapes in
`tests/broker-adapters.test.mjs`. Before enabling a broker for users, place, close and
reconcile a trade on its **practice** account. No broker needs anything configured by the
site owner: every credential, including a cTrader app, comes from the trader. The one optional exception is
`METAAPI_TOKEN`, which lets traders connect MetaTrader with just their login, on the site's MetaApi bill.
