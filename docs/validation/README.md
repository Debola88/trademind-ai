# Strategy validation results

Walk-forward results on Tiingo data, recorded so they are never lost or quietly re-run until something passes. Each strategy was run **once** on these rules.

- **Run:** `npm run strategy:validate -- --strategy <name>`
- **Costs:** 0.4 pip spread, 0.2 pip slippage per side, $3.5 per lot per side commission.
- **Risk:** 1% per trade.
- **Go-live gate:** at least 100 trades, average R above 0, a 95% confidence interval that excludes 0, and a profit factor of at least 1.2.

| Date | Strategy (version) | Data | Out-of-sample trades | Avg R (95% CI) | Win rate | Profit factor | Gate |
|---|---|---|---:|---|---:|---:|---|
| 2026-11-02 | Trend Pullback (`trend-pullback@2026-11-02.2`) | H1 Apr 2025–Nov 2026, D1 Aug 2023–Nov 2026, 4 pairs | 216 | −0.094 (−0.269 to +0.082) | 36.1% | 0.86 | Failed |
| 2026-11-02 | Top-down structure (`top-down-structure@2026-11-02`) | same | 31 | −0.272 (−0.958 to +0.415) | 16.1% | 0.69 | Failed (too few trades) |
| 2026-11-02 | 50 EMA breakout, swing (`ema-breakout@2026-11-02/swing`) | same | 341 | −0.237 (−0.353 to −0.120) | 25.2% | 0.62 | Failed |
| 2026-11-02 | 50 EMA breakout, day (`ema-breakout@2026-11-02/day`) | M15 Apr 2025–Nov 2026, EUR/USD and GBP/USD only | 949 | −0.288 (−0.353 to −0.224) | 26.9% | 0.53 | Failed |

The JSON files hold the full fold-by-fold results and every out-of-sample trade.

Passing the gate would be evidence of an edge in past data, not a guarantee. Failing it means the rules, as written, lost money after costs on data they had not seen.
