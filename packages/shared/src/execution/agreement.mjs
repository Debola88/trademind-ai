// The live trading agreement users accept before a strategy may trade a
// real-money account. Recorded as consent kind "live_trading", version 1.
// Changing the wording means raising the version so everyone accepts again.

export const LIVE_TRADING_AGREEMENT_VERSION = 1;

export const LIVE_TRADING_AGREEMENT =
  "I understand that this strategy will place real orders on my live broker account, without asking me first when automatic mode is on. " +
  "I can lose money, possibly more than I expect, and I am responsible for every trade. I can stop all trading at any time with the kill switch.";
