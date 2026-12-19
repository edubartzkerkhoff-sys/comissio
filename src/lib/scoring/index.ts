export * from "./types";
export { DEFAULT_CONFIG, DEFAULT_WEIGHTS, buildConfig, validateConfig, ScoringConfigError } from "./config";
export { verifyDiscount, discountPct, median } from "./discount";
export { scoreOffer, classify } from "./score";
