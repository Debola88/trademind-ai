// Parameter stability map: the strategy re-tested across a grid of two of its
// own settings. A real edge shows as a broad area of good results around the
// chosen settings (a plateau); a lucky fit shows as one good cell surrounded
// by poor ones (a spike), which usually fails live.

import { describeSeries } from "../strategy-dsl/describe.mjs";
import { validateStrategy } from "../strategy-dsl/schema.mjs";
import { setDefinitionPath } from "./walk-forward.mjs";

/** Series settings that are numbers worth varying (not choices like "output"). */
const SERIES_NUMBERS = ["period", "kPeriod", "dPeriod", "fast", "slow", "signal", "stdDev", "strength"];
const STOP_NUMBERS = ["multiple", "pips", "points", "bufferAtr", "maxStopAtr", "period"];
const TARGET_NUMBERS = ["r", "multiple"];
/** Settings counted in whole numbers. */
const WHOLE = new Set(["period", "kPeriod", "dPeriod", "fast", "slow", "signal", "strength", "timeStopCandles", "candles"]);
/** Multipliers for the five values tried around the current one. */
export const GRID_FACTORS = [0.5, 0.75, 1, 1.25, 1.5];

const OP_WORDS = { ">": "above", ">=": "at or above", "<": "below", "<=": "at or below", crossesAbove: "crosses above", crossesBelow: "crosses below" };

/**
 * Every number in a strategy that the map can vary, with a readable label:
 * indicator lengths, stop and target sizes, the time stop, and the numbers
 * rules compare against ("RSI 2 below 10").
 * @returns {Array<{ path: string, label: string, value: number, whole: boolean }>}
 */
export function stabilitySettings(definition) {
  const settings = [];
  const series = definition?.series ?? {};
  const add = (path, label, value, whole) => {
    if (typeof value === "number" && Number.isFinite(value) && value !== 0) settings.push({ path, label, value, whole });
  };
  for (const [name, item] of Object.entries(series)) {
    for (const key of SERIES_NUMBERS) add(`series.${name}.${key}`, `${describeSeries(item)}: ${key === "period" ? "length" : key}`, item?.[key], WHOLE.has(key));
  }
  for (const key of STOP_NUMBERS) add(`stop.${key}`, `Stop: ${key === "multiple" ? "ATR multiple" : key}`, definition?.stop?.[key], WHOLE.has(key));
  for (const key of TARGET_NUMBERS) add(`target.${key}`, `Target: ${key === "r" ? "reward (R)" : "ATR multiple"}`, definition?.target?.[key], false);
  add("timeStopCandles", "Time stop (candles)", definition?.timeStopCandles, true);

  const walk = (node, path, side) => {
    if (!node || typeof node !== "object") return;
    for (const key of ["all", "any"]) {
      if (Array.isArray(node[key])) node[key].forEach((child, index) => walk(child, `${path}.${key}.${index}`, side));
    }
    if (node.not) walk(node.not, `${path}.not`, side);
    const name = (operand) => (typeof operand === "string" ? describeSeries(series[operand]) : operand && typeof operand === "object" ? describeSeries(series[operand.series]) : "?");
    if (OP_WORDS[node.op]) {
      if (typeof node.right === "number") add(`${path}.right`, `${side}: ${name(node.left)} ${OP_WORDS[node.op]} …`, node.right, false);
      if (typeof node.left === "number") add(`${path}.left`, `${side}: … ${OP_WORDS[node.op]} ${name(node.right)}`, node.left, false);
    }
    if (node.op === "rising" || node.op === "falling") add(`${path}.candles`, `${side}: ${name(node.series)} ${node.op} for … candles`, node.candles, true);
  };
  for (const [side, word] of [["long", "Buy rule"], ["short", "Sell rule"]]) walk(definition?.entry?.[side], `entry.${side}`, word);
  for (const [side, word] of [["long", "Buy exit"], ["short", "Sell exit"]]) {
    (definition?.exits?.[side] ?? []).forEach((exit, index) => walk(exit, `exits.${side}.${index}`, word));
  }
  // The same number can be reached twice (e.g. a series used in two rules); keep one of each path.
  return [...new Map(settings.map((setting) => [setting.path, setting])).values()];
}

/** Five values around a setting's current one (whole numbers stay whole, at least 1). */
export function gridValues(setting) {
  const values = GRID_FACTORS.map((factor) => {
    const raw = setting.value * factor;
    if (setting.whole) return Math.max(1, Math.round(raw));
    // Three significant figures: 12.5, 1.25 and 0.15 stay exact; long decimals are trimmed.
    return Number(raw.toPrecision(3));
  });
  return [...new Set(values)];
}

/**
 * The strategy with two settings changed, or null when that combination is
 * not a valid strategy (for example a fast average longer than the slow one).
 */
export function withSettings(definition, a, b) {
  try {
    const changed = setDefinitionPath(setDefinitionPath(definition, a.path, a.value), b.path, b.value);
    const checked = validateStrategy(changed, { crossMarket: true });
    return checked.valid ? checked.definition : null;
  } catch {
    return null;
  }
}

/** A cell needs this many trades before its result counts. */
export const MIN_CELL_TRADES = 20;

/**
 * A plain verdict on a finished grid.
 * @param {Array<{ a: number, b: number, trades: number, avgR: number | null }>} cells
 * @param {{ a: number, b: number }} current the strategy's own settings
 */
export function stabilityVerdict(cells, current) {
  const counted = cells.filter((cell) => cell.trades >= MIN_CELL_TRADES && cell.avgR !== null);
  const centre = cells.find((cell) => cell.a === current.a && cell.b === current.b) ?? null;
  if (counted.length < 4 || !centre || centre.trades < MIN_CELL_TRADES || centre.avgR === null) {
    return { verdict: "unknown", positivePct: null, title: "Not enough trades to judge", note: "Too few cells had enough trades. Test more markets or a longer history." };
  }
  const positivePct = (counted.filter((cell) => cell.avgR > 0).length / counted.length) * 100;
  if (centre.avgR <= 0) {
    return { verdict: "none", positivePct, title: "No edge here", note: "Your own settings lose money in this test, and the map shows where the rules do better or worse." };
  }
  if (positivePct >= 70) {
    return { verdict: "plateau", positivePct, title: "Broad and stable", note: "Most nearby settings also make money. That is what a real edge looks like: it does not depend on exact numbers." };
  }
  if (positivePct >= 40) {
    return { verdict: "mixed", positivePct, title: "Partly stable", note: "Some nearby settings make money and some do not. The edge is real only in part of this area; keep the risk small." };
  }
  return { verdict: "spike", positivePct, title: "A narrow peak: likely luck", note: "Your settings make money but most nearby settings do not. Results like this usually come from fitting the past and fail live." };
}
