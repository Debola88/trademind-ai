export declare const EVENTS: Readonly<{
  strategyCreated: "strategy_created";
  strategyTranslated: "strategy_translated";
  strategyTested: "strategy_tested";
  strategyActivated: "strategy_activated";
  strategyPaused: "strategy_paused";
  strategyPublished: "strategy_published";
  signalExplained: "signal_explained";
  paperTradeClosed: "paper_trade_closed";
}>;
export type EventName = (typeof EVENTS)[keyof typeof EVENTS];
export declare const EVENT_NAMES: readonly EventName[];
