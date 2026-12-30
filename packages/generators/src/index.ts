export { COVERING_CANDIDATES, COVERING_LIMIT, MATRIX_FULL_LIMIT, breaksRule, combinations, coveringArray, coveringRows, coveringSubset, matrixRows, productRows, tupleCoverage, type ArrayOptions, type Coverage, type CoveringOptions, type Forbid, type ForbidOptions, type LevelRule, type MatrixOptions, type RowsOptions, type SubsetOptions, type TupleOptions } from "./covering.ts";
export { dependsOnLibm, sampler, type DistributionSpec, type Param } from "./distributions.ts";
export { millsRatio, normalCdf, normalQuantile } from "./normal.ts";
export { betaCdf, betaShares, type BetaShares, distributionOf, type Distribution, logBeta, logGamma, remainderQuantile, type TailDistribution } from "./quantiles.ts";
export {
  familyLevels,
  familyMap,
  familyPoints,
  latinHypercube,
  mixColumn,
  oneAtATimePoints,
  randomDesign,
  saltelliDesign,
  saltelliOutputs,
  stratifiedDesign,
  type Dimension,
  type InputFamily,
  type LevelsDimension,
  type Point,
  type PointOf,
  type SaltelliDesign,
  type SaltelliOutputs,
  type SpaceDimension,
  type ValueOf,
} from "./designs.ts";
export { canonicalHash, canonicalJson, createSha256, sha256Hex, type CanonicalOptions, type Sha256, type Sha256Options } from "./hash.ts";
export { SHRINK_CHECKS, SHRINK_TOLERANCE, shrinkPoint, shrinkPointAsync, shrinkTarget, type ShrinkOptions, type ShrinkStep, type Shrunk } from "./shrink.ts";
export {
  /** @deprecated Import it from `@mark1russell7/rigor-generators/recorded`. */
  DIAGRAM_BOX_AREA,
  /** @deprecated Import it from `@mark1russell7/rigor-generators/recorded`. */
  GIT_BLOB_BYTES,
  /** @deprecated Import it from `@mark1russell7/rigor-generators/recorded`. */
  RECORDED_TABLES,
  /** @deprecated Import it from `@mark1russell7/rigor-generators/recorded`. */
  recordedSpec,
  /** @deprecated Import it from `@mark1russell7/rigor-generators/recorded`. */
  type RecordedTable,
} from "./recorded.ts";
export { deriveSeed, fnv1a32, mulberry32, plackettLuceOrder, random, randomOf, seedOf, seedsFrom, stablePick, type Random, type Source } from "./random.ts";
export { wideRandom } from "./wide.ts";
