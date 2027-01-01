// The entry `probability`: the special functions of the normal, beta and gamma laws. It is the layer below this package and
// `@mark1russell7/rigor-statistics`. That package is the public home of these functions, and it exports them from here.
// It depends on this package for its draws, so the functions cannot be in its source: the two packages become a cycle.
export { betaCdf, betaShares, type BetaShares, logBeta, logGamma } from "../beta.ts";
export { millsRatio, normalCdf, normalQuantile } from "../normal.ts";
