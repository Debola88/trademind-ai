// SERVER ONLY: the rules of the Pro-only presets. Never import this from a
// component or any module the browser loads; the browser gets the rules only
// through GET /api/tester/presets/:id, and only on a Pro account. What the
// browser shows before that (name, general description, results) is
// PRO_PRESET_LISTING in presets.mjs.

import { canonicalizeStrategy, validateStrategy } from "./schema.mjs";

/**
 * Each Pro preset's tested results per market (out-of-sample, the same tests
 * as historicalResult), best first, and what to avoid: shown to Pro accounts
 * only, with the rules. Measured 2026-12-13.
 */
const MARKETS = {
  "rsi2-index-pullback": [
    {
      "symbol": "JP225",
      "trades": 24,
      "winRatePct": 83.3,
      "avgR": 0.208
    },
    {
      "symbol": "US500",
      "trades": 33,
      "winRatePct": 84.8,
      "avgR": 0.205
    },
    {
      "symbol": "US30",
      "trades": 36,
      "winRatePct": 69.4,
      "avgR": 0.147
    },
    {
      "symbol": "NAS100",
      "trades": 35,
      "winRatePct": 68.6,
      "avgR": 0.121
    },
    {
      "symbol": "UK100",
      "trades": 30,
      "winRatePct": 63.3,
      "avgR": -0.003
    },
    {
      "symbol": "GER40",
      "trades": 31,
      "winRatePct": 54.8,
      "avgR": -0.007
    }
  ],
  "daily-pullback-hourly-frequent": [
    {
      "symbol": "US30",
      "trades": 76,
      "winRatePct": 80.3,
      "avgR": 0.167
    },
    {
      "symbol": "US500",
      "trades": 77,
      "winRatePct": 70.1,
      "avgR": 0.053
    },
    {
      "symbol": "NAS100",
      "trades": 71,
      "winRatePct": 71.8,
      "avgR": 0.043
    },
    {
      "symbol": "JP225",
      "trades": 79,
      "winRatePct": 68.4,
      "avgR": 0.043
    },
    {
      "symbol": "UK100",
      "trades": 73,
      "winRatePct": 71.2,
      "avgR": 0.037
    },
    {
      "symbol": "GER40",
      "trades": 71,
      "winRatePct": 64.8,
      "avgR": -0.02
    }
  ],
  "daily-pullback-hourly-sturdier": [
    {
      "symbol": "US30",
      "trades": 55,
      "winRatePct": 83.6,
      "avgR": 0.155
    },
    {
      "symbol": "US500",
      "trades": 48,
      "winRatePct": 83.3,
      "avgR": 0.108
    },
    {
      "symbol": "UK100",
      "trades": 51,
      "winRatePct": 70.6,
      "avgR": 0.047
    },
    {
      "symbol": "NAS100",
      "trades": 55,
      "winRatePct": 70.9,
      "avgR": 0.04
    },
    {
      "symbol": "JP225",
      "trades": 58,
      "winRatePct": 69,
      "avgR": 0.018
    },
    {
      "symbol": "GER40",
      "trades": 51,
      "winRatePct": 66.7,
      "avgR": -0.01
    }
  ]
};
const AVOID =
  "Avoid GER40 (slightly negative in testing) and every currency pair, gold and silver: buying dips only works where prices drift upward over time, as stock indices do.";

const RAW_PRO_PRESETS = [
  {
    "id": "rsi2-index-pullback",
    "name": "RSI(2) index pullback",
    "plan": "pro",
    "summary": "Daily, long only, for stock indices (US500, NAS100, US30, GER40, UK100, JP225). Buy at the close when price is above its 200-day average and the 2-period RSI is below 10; sell at the close once price closes above its 5-day average. Stop 3 ATR away, 10-day limit. From Connors and Alvarez's short-term mean reversion research; small wins often, full stops rarely. Run it with Max open positions 2.",
    "historicalResult": {
      "tested": true,
      "period": "Daily Jan 2024 to Nov 2026, 6 indices",
      "outOfSampleTrades": 195,
      "avgR": 0.114,
      "ciLowR": 0.059,
      "ciHighR": 0.168,
      "winRatePct": 72.8,
      "profitFactor": 2.17,
      "passedGate": true
    },
    "definition": {
      "meta": {
        "name": "RSI(2) index pullback",
        "description": "Daily, long only: above the 200-day average, buy when RSI(2) is below 10; exit above the 5-day average. 3 ATR stop, 10-day limit."
      },
      "entryTimeframe": "D1",
      "series": {
        "close": {
          "type": "price",
          "field": "close"
        },
        "sma200": {
          "type": "sma",
          "period": 200
        },
        "sma5": {
          "type": "sma",
          "period": 5
        },
        "rsi2": {
          "type": "rsi",
          "period": 2
        }
      },
      "entry": {
        "long": {
          "all": [
            {
              "op": ">",
              "left": "close",
              "right": "sma200"
            },
            {
              "op": "<",
              "left": "rsi2",
              "right": 10
            }
          ]
        }
      },
      "exits": {
        "long": [
          {
            "op": ">",
            "left": "close",
            "right": "sma5"
          }
        ]
      },
      "stop": {
        "type": "atr",
        "multiple": 3
      },
      "target": {
        "type": "none"
      },
      "timeStopCandles": 10,
      "risk": {
        "riskPercent": 1
      }
    }
  },
  {
    "id": "daily-pullback-hourly-frequent",
    "name": "Daily pullback, hourly entry (frequent)",
    "plan": "pro",
    "summary": "Hourly entries, long only, for stock indices (US500, NAS100, US30, GER40, UK100, JP225). When the daily close is above its 200-day average and the daily 2-period RSI is below 35 (a pullback in an uptrend), buy once the hourly 2-period RSI drops below 20; sell when the hourly close gets back above the daily 5-day average. Stop 6 ATR away, 72-hour limit. About 88 trades per 100 days with a high win rate but small wins: the edge is thin, so check your broker's spreads and start at 0.5% risk. Run it with Max open positions 4 to 6.",
    "historicalResult": {
      "tested": true,
      "period": "Hourly Jun 2025 to Dec 2026, 6 indices",
      "outOfSampleTrades": 447,
      "avgR": 0.055,
      "ciLowR": 0.002,
      "ciHighR": 0.108,
      "winRatePct": 71.1,
      "profitFactor": 1.27,
      "passedGate": true
    },
    "definition": {
      "meta": {
        "name": "Daily pullback, hourly entry (frequent)",
        "description": "Daily uptrend that pulled back (daily RSI(2) below 35): buy when hourly RSI(2) is below 20; exit above the daily 5-day average. 6 ATR stop, 72-hour limit."
      },
      "entryTimeframe": "H1",
      "series": {
        "close": {
          "type": "price",
          "field": "close"
        },
        "rsi2": {
          "type": "rsi",
          "period": 2
        },
        "dclose": {
          "type": "price",
          "field": "close",
          "timeframe": "D1"
        },
        "dsma200": {
          "type": "sma",
          "period": 200,
          "timeframe": "D1"
        },
        "drsi2": {
          "type": "rsi",
          "period": 2,
          "timeframe": "D1"
        },
        "dsma5": {
          "type": "sma",
          "period": 5,
          "timeframe": "D1"
        }
      },
      "entry": {
        "long": {
          "all": [
            {
              "op": ">",
              "left": "dclose",
              "right": "dsma200"
            },
            {
              "op": "<",
              "left": "drsi2",
              "right": 35
            },
            {
              "op": "<",
              "left": "rsi2",
              "right": 20
            }
          ]
        }
      },
      "exits": {
        "long": [
          {
            "op": ">",
            "left": "close",
            "right": "dsma5"
          }
        ]
      },
      "stop": {
        "type": "atr",
        "multiple": 6
      },
      "target": {
        "type": "none"
      },
      "timeStopCandles": 72,
      "risk": {
        "riskPercent": 0.5
      }
    }
  },
  {
    "id": "daily-pullback-hourly-sturdier",
    "name": "Daily pullback, hourly entry (sturdier)",
    "plan": "pro",
    "summary": "Hourly entries, long only, for stock indices (US500, NAS100, US30, GER40, UK100, JP225). When the daily close is above its 200-day average and the daily 2-period RSI is below 35 (a pullback in an uptrend), buy once the hourly 2-period RSI drops below 10; sell when the hourly close gets back above the daily 5-day average. Stop 8 ATR away, 72-hour limit. About 62 trades per 100 days, fewer than the frequent version but with a sturdier edge. Start at 0.5% risk and run it with Max open positions 4 to 6.",
    "historicalResult": {
      "tested": true,
      "period": "Hourly Jun 2025 to Dec 2026, 6 indices",
      "outOfSampleTrades": 318,
      "avgR": 0.059,
      "ciLowR": 0.005,
      "ciHighR": 0.113,
      "winRatePct": 73.9,
      "profitFactor": 1.35,
      "passedGate": true
    },
    "definition": {
      "meta": {
        "name": "Daily pullback, hourly entry (sturdier)",
        "description": "Daily uptrend that pulled back (daily RSI(2) below 35): buy when hourly RSI(2) is below 10; exit above the daily 5-day average. 8 ATR stop, 72-hour limit."
      },
      "entryTimeframe": "H1",
      "series": {
        "close": {
          "type": "price",
          "field": "close"
        },
        "rsi2": {
          "type": "rsi",
          "period": 2
        },
        "dclose": {
          "type": "price",
          "field": "close",
          "timeframe": "D1"
        },
        "dsma200": {
          "type": "sma",
          "period": 200,
          "timeframe": "D1"
        },
        "drsi2": {
          "type": "rsi",
          "period": 2,
          "timeframe": "D1"
        },
        "dsma5": {
          "type": "sma",
          "period": 5,
          "timeframe": "D1"
        }
      },
      "entry": {
        "long": {
          "all": [
            {
              "op": ">",
              "left": "dclose",
              "right": "dsma200"
            },
            {
              "op": "<",
              "left": "drsi2",
              "right": 35
            },
            {
              "op": "<",
              "left": "rsi2",
              "right": 10
            }
          ]
        }
      },
      "exits": {
        "long": [
          {
            "op": ">",
            "left": "close",
            "right": "dsma5"
          }
        ]
      },
      "stop": {
        "type": "atr",
        "multiple": 8
      },
      "target": {
        "type": "none"
      },
      "timeStopCandles": 72,
      "risk": {
        "riskPercent": 0.5
      }
    }
  }
];

/** @type {import("./presets.d.mts").StrategyPreset[]} */
export const PRO_PRESETS = Object.freeze(RAW_PRO_PRESETS.map((preset) => ({ ...preset, markets: MARKETS[preset.id] ?? [], avoid: AVOID })));

/** A Pro-only preset by id, with its rules. */
export function getProPreset(id) {
  return PRO_PRESETS.find((preset) => preset.id === id) ?? null;
}

/**
 * The rules that make a strategy what it is: everything but its name,
 * description and risk per trade (renaming it or changing the risk does not
 * make a Pro preset into a different strategy), in a stable text form.
 */
function rulesKey(definition) {
  const { meta: _meta, risk: _risk, ...rules } = definition;
  return canonicalizeStrategy(rules);
}

// Keyed on the validated form (defaults filled in), the same form incoming rules are compared in.
const BY_RULES = new Map(PRO_PRESETS.map((preset) => [rulesKey(validateStrategy(preset.definition).definition), preset]));

/** The Pro-only preset these rules are (whatever their name or risk), or null. */
export function proPresetFor(definition) {
  const checked = validateStrategy(definition);
  if (!checked.valid) return null;
  return BY_RULES.get(rulesKey(checked.definition)) ?? null;
}

/**
 * Why an account on `planId` may not use these rules, or null when it may.
 * Rules identical to a Pro-only preset (whatever their name or risk) need Pro.
 */
export function presetPlanBlock(planId, definition) {
  if (planId === "pro") return null;
  const preset = proPresetFor(definition);
  return preset ? `"${preset.name}" is part of the Pro plan. Upgrade to Pro to test, save, share or run it.` : null;
}
