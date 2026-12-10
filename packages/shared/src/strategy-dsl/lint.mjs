// Checks a VALID strategy for rules that cannot do what they appear to: a
// condition that can never be true (a value compared with itself, or with an
// identical indicator under another name), contradictions inside one rule,
// the same indicator defined under several names, repeated conditions,
// patterns used on the wrong side, and indicators never used.
//
// validateStrategy (schema.mjs) says whether a strategy can run; this says
// whether it makes sense. Nothing here blocks a test: findings are shown so
// the trader can fix the rules before spending a test on them.
//
//   lintStrategy(definition) → { findings, sides: { long, short } }
//     finding: { level: "never" | "warning" | "info", path, message }
//     sides.long / sides.short: "never" when that entry rule can never fire,
//       "none" when the strategy has no rule for that side, otherwise "ok".

const STRICT = new Set([">", "<", "crossesAbove", "crossesBelow"]);
const INCLUSIVE = new Set([">=", "<="]);
/** Defaults the engine fills in, so `{ type: "ema", period: 20 }` equals the same with source "close". */
const SOURCE_DEFAULT = { ema: "close", sma: "close" };

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** A stable text form of a series definition, with defaults applied. */
function canonicalSeries(item, entryTimeframe) {
  if (!isObject(item)) return "?";
  const filled = { ...item, timeframe: item.timeframe ?? entryTimeframe };
  if (SOURCE_DEFAULT[item.type] && filled.source === undefined) filled.source = SOURCE_DEFAULT[item.type];
  return JSON.stringify(Object.keys(filled).sort().map((key) => [key, filled[key]]));
}

/** One label per distinct indicator: names with identical definitions share a label. */
function seriesIdentity(series, entryTimeframe) {
  const byCanon = new Map();
  const identity = {};
  for (const name of Object.keys(series)) {
    const canon = canonicalSeries(series[name], entryTimeframe);
    if (!byCanon.has(canon)) byCanon.set(canon, name);
    identity[name] = byCanon.get(canon);
  }
  return identity;
}

/** An operand as a comparable key: the same indicator at the same candle gives the same key. */
function operandKey(operand, identity) {
  if (typeof operand === "number") return `n:${operand}`;
  if (typeof operand === "string") return `s:${identity[operand] ?? operand}@0`;
  if (isObject(operand)) return `s:${identity[operand.series] ?? operand.series}@${operand.offset ?? 0}`;
  return "?";
}

const operandName = (operand) => (typeof operand === "string" ? operand : isObject(operand) ? `${operand.series}${operand.offset ? ` (${operand.offset} back)` : ""}` : String(operand));

/** The same comparison written the other way round: A > B is B < A. */
const FLIP = { ">": "<", "<": ">", ">=": "<=", "<=": ">=", crossesAbove: "crossesBelow", crossesBelow: "crossesAbove" };
/** Comparisons that cannot both hold on one candle. */
const OPPOSITE = { ">": ["<", "<="], ">=": ["<"], "<": [">", ">="], "<=": [">"], crossesAbove: ["crossesBelow", "<", "<="], crossesBelow: ["crossesAbove", ">", ">="] };

/** A key for a whole condition, so two that test the same thing compare equal. */
function conditionKey(condition, identity) {
  if (!isObject(condition)) return "?";
  if (condition.op === "rising" || condition.op === "falling") return `${condition.op}:${identity[condition.series] ?? condition.series}:${condition.candles ?? 1}`;
  if (FLIP[condition.op]) {
    const left = operandKey(condition.left, identity);
    const right = operandKey(condition.right, identity);
    // Normalise direction so "A > B" and "B < A" share a key.
    return left <= right ? `${condition.op}:${left}:${right}` : `${FLIP[condition.op]}:${right}:${left}`;
  }
  return JSON.stringify(condition);
}

/**
 * Walks one condition tree. Returns "never", "always" or "maybe" for it, and
 * records findings along the way.
 */
function walk(condition, path, context) {
  const { identity, findings, series } = context;
  if (!isObject(condition)) return "maybe";

  if (Array.isArray(condition.all) || Array.isArray(condition.any)) {
    const key = Array.isArray(condition.all) ? "all" : "any";
    const children = condition[key];
    const results = children.map((child, index) => walk(child, `${path}.${key}[${index}]`, context));
    if (key === "all") {
      const contradicted = checkAllGroup(children, path, context);
      if (contradicted || results.includes("never")) return "never";
      return results.every((result) => result === "always") ? "always" : "maybe";
    }
    if (results.includes("always")) return "always";
    return results.length > 0 && results.every((result) => result === "never") ? "never" : "maybe";
  }

  if (isObject(condition.not)) {
    const inner = walk(condition.not, `${path}.not`, context);
    return inner === "never" ? "always" : inner === "always" ? "never" : "maybe";
  }

  if (STRICT.has(condition.op) || INCLUSIVE.has(condition.op)) {
    const left = operandKey(condition.left, identity);
    const right = operandKey(condition.right, identity);
    if (left === right && !left.startsWith("n:")) {
      const same = operandName(condition.left) === operandName(condition.right)
        ? `${operandName(condition.left)} is compared with itself`
        : `${operandName(condition.left)} and ${operandName(condition.right)} are the same indicator`;
      if (STRICT.has(condition.op)) {
        findings.push({ level: "never", path, message: `This can never be true: ${same}, and a value is never above or below itself.` });
        return "never";
      }
      findings.push({ level: "warning", path, message: `This is always true, so it filters nothing: ${same}.` });
      return "always";
    }
    return "maybe";
  }

  if (condition.op === "rising" || condition.op === "falling") {
    const item = series[condition.series];
    if (isObject(item) && item.type === "pattern" && condition.op === "falling" && item.pattern !== "doji") {
      findings.push({
        level: "info",
        path,
        message: `"${condition.series}" is a pattern (1 when it shows, 0 otherwise), so "falling" means it was on the previous candle and not this one.`,
      });
    }
    return "maybe";
  }
  return "maybe";
}

/** A comparison of an indicator with itself is reported once, as "never true", and skipped by the group checks. */
const selfCompare = (condition, identity) =>
  isObject(condition) && Boolean(FLIP[condition.op]) && operandKey(condition.left, identity) === operandKey(condition.right, identity);

/** Contradictions and repeats among the direct conditions of one "all" group. Returns true when two contradict. */
function checkAllGroup(children, path, context) {
  const { identity, findings } = context;
  let contradicted = false;
  const seen = new Map();
  children.forEach((child, index) => {
    if (!isObject(child) || (!FLIP[child.op] && child.op !== "rising" && child.op !== "falling")) return;
    if (selfCompare(child, identity)) return;
    const key = conditionKey(child, identity);
    const childPath = `${path}.all[${index}]`;
    if (seen.has(key)) {
      findings.push({ level: "warning", path: childPath, message: `This repeats ${seen.get(key)} of the same rule, so it adds nothing.` });
      return;
    }
    seen.set(key, `condition ${index + 1}`);
  });

  for (let i = 0; i < children.length; i += 1) {
    for (let j = i + 1; j < children.length; j += 1) {
      const a = children[i];
      const b = children[j];
      if (!isObject(a) || !isObject(b) || selfCompare(a, identity) || selfCompare(b, identity)) continue;
      // rising and falling on the same indicator, same length.
      if ((a.op === "rising" && b.op === "falling") || (a.op === "falling" && b.op === "rising")) {
        if ((identity[a.series] ?? a.series) === (identity[b.series] ?? b.series) && (a.candles ?? 1) === (b.candles ?? 1)) {
          findings.push({ level: "never", path: `${path}.all[${j}]`, message: `This can never be true together with condition ${i + 1}: the same indicator cannot rise and fall at once.` });
          contradicted = true;
        }
        continue;
      }
      if (!FLIP[a.op] || !FLIP[b.op]) continue;
      const [aLeft, aRight] = [operandKey(a.left, identity), operandKey(a.right, identity)];
      let [bOp, bLeft, bRight] = [b.op, operandKey(b.left, identity), operandKey(b.right, identity)];
      if (bLeft === aRight && bRight === aLeft) [bOp, bLeft, bRight] = [FLIP[bOp], bRight, bLeft];
      if (bLeft === aLeft && bRight === aRight && OPPOSITE[a.op]?.includes(bOp)) {
        findings.push({ level: "never", path: `${path}.all[${j}]`, message: `This contradicts condition ${i + 1}: both cannot be true on the same candle.` });
        contradicted = true;
      }
    }
  }
  return contradicted;
}

/** Series names a strategy refers to anywhere (rules, exits, stop, target). */
function usedSeries(definition) {
  const used = new Set();
  const visit = (node) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!isObject(node)) return;
    for (const [key, value] of Object.entries(node)) {
      if ((key === "left" || key === "right" || key === "value" || key === "low" || key === "high" || key === "series" || key === "longSeries" || key === "shortSeries") && typeof value === "string") used.add(value);
      else visit(value);
    }
  };
  visit(definition.entry);
  visit(definition.exits);
  visit(definition.stop);
  visit(definition.target);
  return used;
}

/** Pattern series the long side waits for in a bearish direction, or the short side bullish. */
function checkPatternSides(definition, findings) {
  const series = definition.series ?? {};
  for (const [side, wrong, word] of [["long", "bearish", "buy"], ["short", "bullish", "sell"]]) {
    const visit = (node, path) => {
      if (Array.isArray(node)) return node.forEach((child, index) => visit(child, `${path}[${index}]`));
      if (!isObject(node)) return;
      if (node.op === "rising" && isObject(series[node.series]) && series[node.series].type === "pattern" && series[node.series].direction === wrong) {
        findings.push({ level: "warning", path, message: `The ${word} rule waits for a ${wrong} pattern ("${node.series}"). Check this is intended.` });
      }
      for (const [key, value] of Object.entries(node)) if (key === "all" || key === "any" || key === "not") visit(value, `${path}.${key}`);
    };
    visit(definition.entry?.[side], `entry.${side}`);
  }
}

/**
 * A finding's place in words: "entry.long.all[3]" → "Buy rule, condition 4".
 * Nested groups add "group N" steps; series and other places are named plainly.
 */
export function describeLintPath(path) {
  const side = /^(entry|exits)\.(long|short)/.exec(path);
  if (side) {
    const rule = side[1] === "entry" ? (side[2] === "long" ? "Buy rule" : "Sell rule") : side[2] === "long" ? "Buy exit" : "Sell exit";
    const steps = [...path.slice(side[0].length).matchAll(/\.(all|any)\[(\d+)\]|^\[(\d+)\]/g)].map((match) => Number(match[2] ?? match[3]) + 1);
    if (steps.length === 0) return rule;
    return `${rule}, condition ${steps.join(".")}`;
  }
  if (path.startsWith("series")) return "Indicators";
  return path;
}

export function lintStrategy(definition) {
  const findings = [];
  const sides = { long: "none", short: "none" };
  if (!isObject(definition) || !isObject(definition.series)) return { findings, sides };
  const series = definition.series;
  const identity = seriesIdentity(series, definition.entryTimeframe);
  const context = { identity, findings, series };

  // The same indicator under several names.
  const groups = new Map();
  for (const name of Object.keys(series)) {
    const label = identity[name];
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(name);
  }
  for (const names of groups.values()) {
    if (names.length > 1) {
      findings.push({
        level: "warning",
        path: `series.${names[0]}`,
        message: `${names.map((name) => `"${name}"`).join(", ")} are the same indicator with the same settings, whatever their names suggest.`,
      });
    }
  }

  for (const side of ["long", "short"]) {
    if (definition.entry?.[side] === undefined) continue;
    sides[side] = walk(definition.entry[side], `entry.${side}`, context);
    if (sides[side] === "never") {
      findings.push({ level: "never", path: `entry.${side}`, message: `The ${side === "long" ? "buy" : "sell"} rule can never be true, so it will never open a trade.` });
    }
  }
  for (const side of ["long", "short"]) {
    (definition.exits?.[side] ?? []).forEach((exit, index) => walk(exit, `exits.${side}[${index}]`, context));
  }
  checkPatternSides(definition, findings);

  const used = usedSeries(definition);
  const unused = Object.keys(series).filter((name) => !used.has(name));
  if (unused.length > 0) {
    findings.push({ level: "info", path: "series", message: `Defined but never used: ${unused.map((name) => `"${name}"`).join(", ")}.` });
  }

  // Most serious first.
  const rank = { never: 0, warning: 1, info: 2 };
  findings.sort((a, b) => rank[a.level] - rank[b.level]);
  const verdict = (value) => (value === "none" ? "none" : value === "never" ? "never" : "ok");
  return { findings, sides: { long: verdict(sides.long), short: verdict(sides.short) } };
}

/** True when no entry rule the strategy has can ever fire, so a test cannot produce a trade. */
export function cannotTrade(result) {
  const defined = [result.sides.long, result.sides.short].filter((side) => side !== "none");
  return defined.length > 0 && defined.every((side) => side === "never");
}
