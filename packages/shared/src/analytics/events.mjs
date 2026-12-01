// Every behaviour event the app records, named once. Events are only stored
// for users who opted in (Settings → Notifications → "Help improve …").
// They are the raw material for the future in-app assistant, which will learn
// how each trader works. Add new names here; track() rejects unknown ones.

export const EVENTS = Object.freeze({
  strategyCreated: "strategy_created",
  strategyTranslated: "strategy_translated",
  strategyTested: "strategy_tested",
  strategyActivated: "strategy_activated",
  strategyPaused: "strategy_paused",
  strategyPublished: "strategy_published",
  signalExplained: "signal_explained",
  paperTradeClosed: "paper_trade_closed",
});

export const EVENT_NAMES = Object.freeze(Object.values(EVENTS));
