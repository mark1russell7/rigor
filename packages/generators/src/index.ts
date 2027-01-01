// The root entry has the seeded random numbers: the source, the draws and the seeds. Each other subject has its own entry.
// The root entry of 0.3 exported each subject. Those names stay here as deprecated exports, and 0.4.0 removes them.
// Each one is a declaration, not an `export { name } from`: the build of the types drops a comment in an export list, and a
// user then sees no deprecation. A name is the same value as in its entry, so a bundler still drops each one with no use.
import * as covering from "./covering.ts";
import * as designs from "./entries/designs.ts";
import * as distributions from "./entries/distributions.ts";
import * as hash from "./hash.ts";
import * as probability from "./entries/probability.ts";
import * as recorded from "./recorded.ts";
import * as shrink from "./shrink.ts";

export { deriveSeed, fnv1a32, mulberry32, plackettLuceOrder, random, randomOf, seedOf, seedsFrom, stablePick, type Random, type Source } from "./random.ts";
export { wideRandom } from "./wide.ts";

/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export const COVERING_CANDIDATES: typeof covering.COVERING_CANDIDATES = covering.COVERING_CANDIDATES;
/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export const COVERING_LIMIT: typeof covering.COVERING_LIMIT = covering.COVERING_LIMIT;
/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export const MATRIX_FULL_LIMIT: typeof covering.MATRIX_FULL_LIMIT = covering.MATRIX_FULL_LIMIT;
/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export const breaksRule: typeof covering.breaksRule = covering.breaksRule;
/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export const combinations: typeof covering.combinations = covering.combinations;
/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export const coveringArray: typeof covering.coveringArray = covering.coveringArray;
/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export const coveringRows: typeof covering.coveringRows = covering.coveringRows;
/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export const coveringSubset: typeof covering.coveringSubset = covering.coveringSubset;
/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export const matrixRows: typeof covering.matrixRows = covering.matrixRows;
/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export const productRows: typeof covering.productRows = covering.productRows;
/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export const tupleCoverage: typeof covering.tupleCoverage = covering.tupleCoverage;
/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export type ArrayOptions = covering.ArrayOptions;
/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export type Coverage = covering.Coverage;
/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export type CoveringOptions = covering.CoveringOptions;
/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export type Forbid = covering.Forbid;
/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export type ForbidOptions = covering.ForbidOptions;
/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export type LevelRule = covering.LevelRule;
/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export type MatrixOptions = covering.MatrixOptions;
/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export type RowsOptions = covering.RowsOptions;
/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export type SubsetOptions = covering.SubsetOptions;
/** @deprecated Import it from `@mark1russell7/rigor-generators/covering`. */
export type TupleOptions = covering.TupleOptions;

/** @deprecated Import it from `@mark1russell7/rigor-generators/designs`. */
export const familyLevels: typeof designs.familyLevels = designs.familyLevels;
/** @deprecated Import it from `@mark1russell7/rigor-generators/designs`. */
export const familyMap: typeof designs.familyMap = designs.familyMap;
/** @deprecated Import it from `@mark1russell7/rigor-generators/designs`. */
export const familyPoints: typeof designs.familyPoints = designs.familyPoints;
/** @deprecated Import it from `@mark1russell7/rigor-generators/designs`. */
export const latinHypercube: typeof designs.latinHypercube = designs.latinHypercube;
/** @deprecated Import it from `@mark1russell7/rigor-generators/designs`. */
export const mixColumn: typeof designs.mixColumn = designs.mixColumn;
/** @deprecated Import it from `@mark1russell7/rigor-generators/designs`. */
export const oneAtATimePoints: typeof designs.oneAtATimePoints = designs.oneAtATimePoints;
/** @deprecated Import it from `@mark1russell7/rigor-generators/designs`. */
export const randomDesign: typeof designs.randomDesign = designs.randomDesign;
/** @deprecated Import it from `@mark1russell7/rigor-generators/designs`. */
export const saltelliDesign: typeof designs.saltelliDesign = designs.saltelliDesign;
/** @deprecated Import it from `@mark1russell7/rigor-generators/designs`. */
export const saltelliOutputs: typeof designs.saltelliOutputs = designs.saltelliOutputs;
/** @deprecated Import it from `@mark1russell7/rigor-generators/designs`. */
export const stratifiedDesign: typeof designs.stratifiedDesign = designs.stratifiedDesign;
/** @deprecated Import it from `@mark1russell7/rigor-generators/designs`. */
export type Dimension = designs.Dimension;
/** @deprecated Import it from `@mark1russell7/rigor-generators/designs`. */
export type InputFamily<D extends designs.SpaceDimension = designs.Dimension> = designs.InputFamily<D>;
/** @deprecated Import it from `@mark1russell7/rigor-generators/designs`. */
export type LevelsDimension<L = unknown> = designs.LevelsDimension<L>;
/** @deprecated Import it from `@mark1russell7/rigor-generators/designs`. */
export type Point = designs.Point;
/** @deprecated Import it from `@mark1russell7/rigor-generators/designs`. */
export type PointOf<D extends designs.SpaceDimension> = designs.PointOf<D>;
/** @deprecated Import it from `@mark1russell7/rigor-generators/designs`. */
export type SaltelliDesign<T = number> = designs.SaltelliDesign<T>;
/** @deprecated Import it from `@mark1russell7/rigor-generators/designs`. */
export type SaltelliOutputs = designs.SaltelliOutputs;
/** @deprecated Import it from `@mark1russell7/rigor-generators/designs`. */
export type SpaceDimension = designs.SpaceDimension;
/** @deprecated Import it from `@mark1russell7/rigor-generators/designs`. */
export type ValueOf<D extends designs.SpaceDimension> = designs.ValueOf<D>;

/** @deprecated Import it from `@mark1russell7/rigor-generators/distributions`. */
export const dependsOnLibm: typeof distributions.dependsOnLibm = distributions.dependsOnLibm;
/** @deprecated Import it from `@mark1russell7/rigor-generators/distributions`. */
export const distributionOf: typeof distributions.distributionOf = distributions.distributionOf;
/** @deprecated Import it from `@mark1russell7/rigor-generators/distributions`. */
export const remainderQuantile: typeof distributions.remainderQuantile = distributions.remainderQuantile;
/** @deprecated Import it from `@mark1russell7/rigor-generators/distributions`. */
export const sampler: typeof distributions.sampler = distributions.sampler;
/** @deprecated Import it from `@mark1russell7/rigor-generators/distributions`. */
export type Distribution = distributions.Distribution;
/** @deprecated Import it from `@mark1russell7/rigor-generators/distributions`. */
export type DistributionSpec = distributions.DistributionSpec;
/** @deprecated Import it from `@mark1russell7/rigor-generators/distributions`. */
export type Param = distributions.Param;
/** @deprecated Import it from `@mark1russell7/rigor-generators/distributions`. */
export type TailDistribution = distributions.TailDistribution;

/** @deprecated Import it from `@mark1russell7/rigor-generators/hash`. */
export const canonicalHash: typeof hash.canonicalHash = hash.canonicalHash;
/** @deprecated Import it from `@mark1russell7/rigor-generators/hash`. */
export const canonicalJson: typeof hash.canonicalJson = hash.canonicalJson;
/** @deprecated Import it from `@mark1russell7/rigor-generators/hash`. */
export const createSha256: typeof hash.createSha256 = hash.createSha256;
/** @deprecated Import it from `@mark1russell7/rigor-generators/hash`. */
export const sha256Hex: typeof hash.sha256Hex = hash.sha256Hex;
/** @deprecated Import it from `@mark1russell7/rigor-generators/hash`. */
export type CanonicalOptions = hash.CanonicalOptions;
/** @deprecated Import it from `@mark1russell7/rigor-generators/hash`. */
export type Sha256 = hash.Sha256;
/** @deprecated Import it from `@mark1russell7/rigor-generators/hash`. */
export type Sha256Options = hash.Sha256Options;

/** @deprecated Import it from `@mark1russell7/rigor-statistics`. */
export const betaCdf: typeof probability.betaCdf = probability.betaCdf;
/** @deprecated Import it from `@mark1russell7/rigor-statistics`. */
export const betaShares: typeof probability.betaShares = probability.betaShares;
/** @deprecated Import it from `@mark1russell7/rigor-statistics`. */
export const logBeta: typeof probability.logBeta = probability.logBeta;
/** @deprecated Import it from `@mark1russell7/rigor-statistics`. */
export const logGamma: typeof probability.logGamma = probability.logGamma;
/** @deprecated Import it from `@mark1russell7/rigor-statistics`. */
export const millsRatio: typeof probability.millsRatio = probability.millsRatio;
/** @deprecated Import it from `@mark1russell7/rigor-statistics`. */
export const normalCdf: typeof probability.normalCdf = probability.normalCdf;
/** @deprecated Import it from `@mark1russell7/rigor-statistics`. */
export const normalQuantile: typeof probability.normalQuantile = probability.normalQuantile;
/** @deprecated Import it from `@mark1russell7/rigor-statistics`. */
export type BetaShares = probability.BetaShares;

/** @deprecated Import it from `@mark1russell7/rigor-generators/recorded`. */
export const DIAGRAM_BOX_AREA: typeof recorded.DIAGRAM_BOX_AREA = recorded.DIAGRAM_BOX_AREA;
/** @deprecated Import it from `@mark1russell7/rigor-generators/recorded`. */
export const GIT_BLOB_BYTES: typeof recorded.GIT_BLOB_BYTES = recorded.GIT_BLOB_BYTES;
/** @deprecated Import it from `@mark1russell7/rigor-generators/recorded`. */
export const RECORDED_TABLES: typeof recorded.RECORDED_TABLES = recorded.RECORDED_TABLES;
/** @deprecated Import it from `@mark1russell7/rigor-generators/recorded`. */
export const recordedSpec: typeof recorded.recordedSpec = recorded.recordedSpec;
/** @deprecated Import it from `@mark1russell7/rigor-generators/recorded`. */
export type RecordedTable = recorded.RecordedTable;

/** @deprecated Import it from `@mark1russell7/rigor-generators/shrink`. */
export const SHRINK_CHECKS: typeof shrink.SHRINK_CHECKS = shrink.SHRINK_CHECKS;
/** @deprecated Import it from `@mark1russell7/rigor-generators/shrink`. */
export const SHRINK_TOLERANCE: typeof shrink.SHRINK_TOLERANCE = shrink.SHRINK_TOLERANCE;
/** @deprecated Import it from `@mark1russell7/rigor-generators/shrink`. */
export const shrinkPoint: typeof shrink.shrinkPoint = shrink.shrinkPoint;
/** @deprecated Import it from `@mark1russell7/rigor-generators/shrink`. */
export const shrinkPointAsync: typeof shrink.shrinkPointAsync = shrink.shrinkPointAsync;
/** @deprecated Import it from `@mark1russell7/rigor-generators/shrink`. */
export const shrinkTarget: typeof shrink.shrinkTarget = shrink.shrinkTarget;
/** @deprecated Import it from `@mark1russell7/rigor-generators/shrink`. */
export type ShrinkOptions = shrink.ShrinkOptions;
/** @deprecated Import it from `@mark1russell7/rigor-generators/shrink`. */
export type ShrinkStep<V = number> = shrink.ShrinkStep<V>;
/** @deprecated Import it from `@mark1russell7/rigor-generators/shrink`. */
export type Shrunk<V = number> = shrink.Shrunk<V>;
