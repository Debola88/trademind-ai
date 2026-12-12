// Every feature flag lives here, so it is easy to see what is switched on.
// Flags are read from the environment at call time (not at import), which
// keeps tests able to flip them. Next.js only inlines NEXT_PUBLIC_ variables
// written out literally, so the dynamic lookup below works on the server only:
// read flags in a server component or route and pass the result to the client.

const DEFINITIONS = {
  // Placing real-money orders through a connected live broker account.
  liveExecution: { env: "LIVE_EXECUTION_ENABLED", default: false },
  // CFD instruments (indices, commodities, stocks, crypto) beyond FX pairs.
  cfd: { env: "NEXT_PUBLIC_CFD_ENABLED", default: false },
  // Channels, direct messages, profiles.
  community: { env: "NEXT_PUBLIC_COMMUNITY_ENABLED", default: false },
  // Describing a strategy in plain English (calls a paid AI model).
  nlStrategy: { env: "NEXT_PUBLIC_NL_STRATEGY_ENABLED", default: false },
  // AI reviews of signals: "AI Analysis" on official signals and "Explain" on
  // a strategy's signals. Each request calls a paid AI model, so off by default.
  aiReviews: { env: "NEXT_PUBLIC_AI_REVIEWS_ENABLED", default: false },
};

export const FLAG_NAMES = Object.freeze(Object.keys(DEFINITIONS));

function parse(value, fallback) {
  if (value === undefined || value === "") return fallback;
  return value === "true" || value === "1";
}

export function isEnabled(name, env = process.env) {
  const definition = DEFINITIONS[name];
  if (!definition) throw new Error(`Unknown feature flag "${name}".`);
  return parse(env[definition.env], definition.default);
}

export function flagEnvName(name) {
  const definition = DEFINITIONS[name];
  if (!definition) throw new Error(`Unknown feature flag "${name}".`);
  return definition.env;
}
