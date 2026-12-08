// JSON merge patch (RFC 7386): objects merge key by key, any other value
// replaces, null deletes. Used for the choices on a question card.

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

export function applyMergePatch(target, patch) {
  if (!isPlainObject(patch)) return structuredClone(patch);
  const result = isPlainObject(target) ? structuredClone(target) : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete result[key];
    else result[key] = applyMergePatch(result[key], value);
  }
  return result;
}

const LABELS = {
  "risk.riskPercent": "Risk per trade (%)",
  "risk.maxDailyLosses": "Losses before stopping for the day",
  "stop.multiple": "Stop distance (× ATR)",
  "stop.period": "Stop ATR period",
  "stop.bufferAtr": "Extra room beyond the level (× ATR)",
  "stop.maxStopAtr": "Skip trades with a stop wider than (× ATR)",
  "stop.pips": "Stop (pips)",
  "stop.points": "Stop (points)",
  "target.r": "Target (× risk)",
  "target.multiple": "Target (× ATR)",
  timeStopCandles: "Close after (candles)",
  "filters.minRewardRisk": "Minimum reward to risk",
  "filters.avoidOpenGapMinutes": "Wait after the open (minutes)",
  "filters.confirmCandles": "Candles to confirm for",
};

const PARAM_LABELS = {
  period: "period",
  fast: "fast period",
  slow: "slow period",
  signal: "signal period",
  kPeriod: "%K period",
  dPeriod: "%D period",
  stdDev: "standard deviations",
  strength: "strength",
};

/**
 * The numbers a trader is likely to want to adjust, with where they live in
 * the definition: indicator settings, stop, target, risk and thresholds used
 * in conditions (such as the 30 in "RSI below 30").
 */
export function adjustableNumbers(definition) {
  const items = [];
  for (const [name, series] of Object.entries(definition.series ?? {})) {
    for (const [param, value] of Object.entries(series)) {
      if (typeof value === "number" && PARAM_LABELS[param]) {
        items.push({ path: ["series", name, param], label: `${name} ${PARAM_LABELS[param]}`, value, integer: true });
      }
    }
  }
  const pushIf = (path, integer = false) => {
    const value = path.reduce((node, key) => (node == null ? undefined : node[key]), definition);
    if (typeof value === "number") items.push({ path, label: LABELS[path.join(".")] ?? path.join("."), value, integer });
  };
  ["multiple", "period", "bufferAtr", "maxStopAtr", "pips", "points"].forEach((key) => pushIf(["stop", key], key === "period"));
  ["r", "multiple"].forEach((key) => pushIf(["target", key]));
  pushIf(["timeStopCandles"], true);
  pushIf(["filters", "minRewardRisk"]);
  pushIf(["filters", "avoidOpenGapMinutes"], true);
  pushIf(["filters", "confirmCandles"], true);
  pushIf(["risk", "riskPercent"]);
  pushIf(["risk", "maxDailyLosses"], true);

  // Numeric thresholds inside entry and exit conditions.
  const walk = (condition, path, side) => {
    if (!condition || typeof condition !== "object") return;
    if (Array.isArray(condition.all)) condition.all.forEach((child, index) => walk(child, [...path, "all", index], side));
    else if (Array.isArray(condition.any)) condition.any.forEach((child, index) => walk(child, [...path, "any", index], side));
    else if (condition.not) walk(condition.not, [...path, "not"], side);
    else {
      for (const key of ["left", "right", "value", "low", "high"]) {
        if (typeof condition[key] === "number") {
          const other = typeof condition.left === "string" ? condition.left : typeof condition.series === "string" ? condition.series : "value";
          items.push({ path: [...path, key], label: `${side}: ${other} ${condition.op} …`, value: condition[key], integer: false });
        }
      }
      if (typeof condition.candles === "number") {
        items.push({ path: [...path, "candles"], label: `${side}: ${condition.series} ${condition.op} for (candles)`, value: condition.candles, integer: true });
      }
    }
  };
  walk(definition.entry?.long, ["entry", "long"], "Buy");
  walk(definition.entry?.short, ["entry", "short"], "Sell");
  // Thresholds of 0 on trend-direction series are structural, not settings.
  return items.filter((item) => !(item.value === 0 && item.path[0] === "entry"));
}

/** A copy of the definition with one number replaced. */
export function setNumberAt(definition, path, value) {
  const copy = structuredClone(definition);
  let node = copy;
  for (const key of path.slice(0, -1)) node = node[key];
  node[path.at(-1)] = value;
  return copy;
}
