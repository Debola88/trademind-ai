import type { PillTone } from "../ui/status-pill";
import type { StrategyRow } from "@/lib/client/strategies-api";

export const STATUS_LABEL: Record<StrategyRow["status"], { label: string; tone: PillTone; hint: string }> = {
  draft: { label: "Draft", tone: "neutral", hint: "The current rules have not been tested yet." },
  tested: { label: "Tested", tone: "info", hint: "The current rules have a completed test." },
  signals: { label: "Signals", tone: "positive", hint: "Running: new signals are shown, no trades are placed." },
  paper: { label: "Forward testing", tone: "positive", hint: "Running: signals open paper trades by your rules, shown in Positions." },
  broker: { label: "Broker", tone: "info", hint: "Running: signals become real orders on your connected broker account, within your limits." },
  paused: { label: "Paused", tone: "warning", hint: "Not evaluating new candles. Open paper trades are kept." },
};

export const EVENT_LABEL: Record<string, string> = {
  activated: "Started",
  paused: "Paused",
  resumed: "Resumed",
  stopped: "Stopped",
  version_changed: "New rules published",
  instruments_changed: "Markets changed",
  mode_changed: "Mode changed",
  auto_paused: "Paused automatically",
};
