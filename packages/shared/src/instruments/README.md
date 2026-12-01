# Instruments

Everything that differs between markets lives here, so the rest of the code
never special-cases a symbol. Pure modules: no I/O, no environment variables;
used by the browser, the server and the backtest engine alike.

| File | Purpose |
|---|---|
| `registry.mjs` | The list of markets and their contract specifications. |
| `sizing.mjs` | Point value, position size, margin, leverage caps, financing, currency conversion. |
| `trading-hours.mjs` | Open/closed checks, weekend close, rollover counting (time-zone aware). |
| `market-access.mjs` | Who may use CFDs: feature switch, country, risk warning. |

## Terms

- **Point**: the price step stops and costs are measured in (`pipSize`).
  FX traders call it a pip. 0.0001 for EUR/USD, 0.01 for USD/JPY and gold, 1 for indices.
- **Lot**: `contractSize` units of the underlying: 100,000 currency units,
  100 oz of gold, 1 × an index, 1 share.
- **Quote currency**: what P&L is made in before conversion. EUR for GER40,
  GBP for UK100 and EUR/GBP, USD for most others.

## Invariants

- A strategy definition never names a market; the market is chosen when testing
  or deploying. Adding a market never requires changing a strategy.
- The original four FX pairs keep their original costs and maths, so FX results
  from before the registry are reproducible. Tests guard this.
- All money is computed in the account currency (USD in backtests). Markets not
  quoted in USD need an exchange rate; `usdConversionSymbol` names the FX pair,
  and the call fails loudly (`ConversionError`) rather than guessing.
- Sizes are always rounded **down** to the lot step and never exceed the
  leverage cap; a size below the minimum is rejected, never rounded up.
- Costs and financing here are typical figures for backtests. Live trading uses
  the broker's own numbers.
- Exchange holidays are not modelled.

## Adding a market

1. Add an entry to `DEFINITIONS` in `registry.mjs` (copy a similar market).
2. Make sure its `dataSource` can serve it (`apps/api/src/lib/market-data/providers.ts`);
   for OANDA set `brokerSymbols.oanda`.
3. Run `npm test`; the registry test checks every field.
4. Add it to `MARKET_DATA_SYMBOLS` and backfill its candles.

No database migration is needed: the database only checks a symbol's format.
