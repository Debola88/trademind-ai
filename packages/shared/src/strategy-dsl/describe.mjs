// Strategy rules in plain words, for people reading why a market has or has
// not got a setup: "EMA 20 crosses above EMA 50", "RSI 14 below 30".

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** A series definition as a short label: "EMA 20", "RSI 14", "Close (daily)". */
export function describeSeries(item) {
  if (!item || typeof item !== "object") return "?";
  const source = item.source && item.source !== "close" ? ` of ${item.source}` : "";
  let label;
  switch (item.type) {
    case "price":
      label = capital(item.field ?? "close");
      break;
    case "ema":
    case "sma":
      label = `${item.type.toUpperCase()} ${item.period}${source}`;
      break;
    case "rsi":
    case "atr":
      label = `${item.type.toUpperCase()} ${item.period}`;
      break;
    case "macd":
      label = `MACD ${item.output ?? "line"}`;
      break;
    case "stochastic":
      label = `Stochastic %${(item.output ?? "k").toUpperCase()}`;
      break;
    case "bollinger":
      label = `Bollinger ${item.output ?? "middle"} band`;
      break;
    case "donchian":
      label = `${item.period}-candle ${item.output ?? "high"}`;
      break;
    case "highest":
    case "lowest":
      label = `${capital(item.type)} ${item.source ?? "close"} of ${item.period} candles`;
      break;
    case "swing":
      label = `Last swing ${item.kind ?? "high"}`;
      break;
    case "structureTrend":
      label = "Market structure trend";
      break;
    case "pattern":
      label = `${capital(item.direction ?? "")} ${item.pattern ?? "pattern"}`.trim();
      break;
    case "ibs":
      label = "IBS (close within the candle's range)";
      break;
    default:
      label = String(item.type ?? "?");
  }
  const timeframe = { D1: "daily", W1: "weekly", H4: "4-hour", H1: "1-hour", M15: "15-minute" }[item.timeframe];
  const withTimeframe = timeframe ? `${label} (${timeframe})` : label;
  return item.market ? `${withTimeframe} of ${item.market}` : withTimeframe;
}

function describeOperand(operand, series) {
  if (typeof operand === "number") return String(operand);
  if (typeof operand === "string") return describeSeries(series[operand]);
  if (operand && typeof operand === "object") {
    const label = describeSeries(series[operand.series]);
    return operand.offset ? `${label} ${operand.offset} candle${operand.offset === 1 ? "" : "s"} ago` : label;
  }
  return "?";
}

const COMPARE_WORDS = { ">": "above", ">=": "at or above", "<": "below", "<=": "at or below", crossesAbove: "crosses above", crossesBelow: "crosses below" };

/** A condition (or all / any / not group) as a sentence fragment. */
export function describeCondition(condition, series = {}) {
  if (!condition || typeof condition !== "object") return "?";
  if ("all" in condition) return condition.all.map((child) => describeCondition(child, series)).join(" and ");
  if ("any" in condition) return `any of: ${condition.any.map((child) => describeCondition(child, series)).join("; ")}`;
  if ("not" in condition) return `not (${describeCondition(condition.not, series)})`;
  switch (condition.op) {
    case "between":
      return `${describeOperand(condition.value, series)} between ${describeOperand(condition.low, series)} and ${describeOperand(condition.high, series)}`;
    case "rising":
    case "falling":
      return `${describeSeries(series[condition.series])} ${condition.op} for ${condition.candles} candle${condition.candles === 1 ? "" : "s"}`;
    default: {
      // Market structure is +1 (up) or -1 (down): "above 0" means an uptrend.
      const item = typeof condition.left === "string" ? series[condition.left] : null;
      if (item?.type === "structureTrend" && condition.right === 0 && [">", "<"].includes(condition.op)) {
        const timeframe = { D1: "Daily", W1: "Weekly", H4: "4-hour", H1: "1-hour", M15: "15-minute" }[item.timeframe] ?? "Market";
        return `${timeframe} market structure is ${condition.op === ">" ? "up" : "down"}`;
      }
      return `${describeOperand(condition.left, series)} ${COMPARE_WORDS[condition.op] ?? condition.op} ${describeOperand(condition.right, series)}`;
    }
  }
}
