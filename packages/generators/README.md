# @mark1russell7/rigor-generators

A seeded random number generator (mulberry32) with the draws that tests and benchmarks make. It operates in Node and in a browser, and it has no dependencies.

The same seed gives the same numbers on each platform, with three exceptions: `normal`, `gumbel` and `plackettLuceOrder`. They use `Math.log` or `Math.cos`, whose last digit can change between JavaScript engines. The generator is not for cryptography.

```sh
npm install @mark1russell7/rigor-generators
```

## Use

```ts
import { random, seedsFrom } from "@mark1russell7/rigor-generators";

const r = random(42); // or random("night 2026-10-29"): a text seed is hashed
r.next(); // a number from 0 (included) to 1 (not included)
r.int(1, 6); // an integer from 1 to 6, both included
r.below(10); // an integer from 0 to 9
r.range(-1, 1); // a number from -1 (included) to 1 (not included)
r.chance(0.3); // true with the probability 0.3
r.pick(["a", "b", "c"]); // one item
r.weighted([1, 2, 3]); // an index: 2 has the probability 3/6
r.shuffle([1, 2, 3, 4]); // a new list in a random order
r.sample([1, 2, 3, 4], 2); // 2 different items
r.normal(10, 2); // a normal value with the mean 10 and the standard deviation 2
r.gumbel(0, 1); // a Gumbel value: add it to the log of each weight, and sort, for a weighted random order
r.fork("lanes"); // a generator for one part of the work, with its own stream
r.seed; // the 32-bit seed: write it in each failure message

// The seeds of a run: the seeds of the environment variable SEED (for example "7" or "1,3,9-11"), else the defaults.
for (const seed of seedsFrom(process.env.SEED, [1, 2, 3, 4, 5])) {
  // ...
}
```

The package also exports the parts: `mulberry32(seed)` (the raw source), `fnv1a32(text, options)` (the FNV-1a hash), `seedOf(seed)`, `deriveSeed(seed, label)` and `randomOf(source, seed)` (the draws over a source that you give).

A seed is a string, or a whole number from 0 to 4294967295. `seedOf` reads only the low 32 bits of a number and no fraction. Thus 0, 0.5 and 2^32 give the same stream. For `randomOf`, give the result of `seedOf`, because the forks read the seed as it is.

### The entries

The root entry has the seeded random numbers: `random`, `wideRandom` and their parts. Each other subject has its own entry:

| Entry | Subject |
| --- | --- |
| `/distributions` | Families of size distributions: `sampler`, `distributionOf`, `remainderQuantile`, `dependsOnLibm` |
| `/recorded` | The tables of recorded sizes |
| `/designs` | Input families and designs: `familyPoints`, `latinHypercube`, `saltelliDesign` and others |
| `/covering` | Pairwise and covering arrays: `coveringRows`, `coveringArray`, `tupleCoverage`, `matrixRows` and others |
| `/shrink` | The shrink of a point that fails: `shrinkPoint`, `shrinkPointAsync`, `shrinkTarget` |
| `/hash` | Canonical JSON and content hashes: `canonicalJson`, `canonicalHash`, `sha256Hex`, `createSha256` |
| `/probability` | The special functions of the normal, beta and gamma laws. Import them from `@mark1russell7/rigor-statistics`, which is their home |

The root entry also exports the names of these entries. That form is deprecated, and version 0.4.0 removes it. To move, change only the path of the import.

### The limits of the default source, and `wideRandom`

The default source is mulberry32. It has 32 bits of state, and its records are in many repositories, so it stays the default. It has these limits:

- All seeds and all forks are places in one cycle of 2^32 numbers. A fork starts at another place of the same cycle, thus two long streams can share numbers. Of 1,000 forks with 1,000,000 draws each, approximately 233 pairs share numbers.
- The seed of a fork has 32 bits. Of 100,000 labels, approximately one pair has the same stream.
- A number has 32 bits. Thus `next` gives a multiple of 2^-32, and `range` over a large range has steps. In a range with few doubles, `range` can round up to its maximum.
- Almost each normal sample is within 6.7 standard deviations of the mean, because the smallest number above 0 is 2^-32.
- A shuffle starts at one of 2^32 seeds. Thus the first shuffle of a stream cannot reach each order of 13 items or more.

`below` and `int` are uniform for each range of safe integers. Up to 2^20 integers, they take one draw, and the probabilities of two integers differ by a share of 1/4096 at most. Above 2^20, they reject the uneven rest and draw again. Above 2^32, they take two draws for each try.

`wideRandom(seed)` gives the same draws from sfc32, a source with 128 bits of state:

```ts
import { wideRandom } from "@mark1russell7/rigor-generators";

const r = wideRandom(42);
r.next(); // a number with 53 bits
r.fork("replica-1").fork("arrivals"); // the state comes from SHA-256 of the seed and of the full path of the labels
```

- The numbers are not those of `random` for the same seed. Use it for new work, and keep `random` where a record exists.
- A normal sample is within 7.5 standard deviations of the mean, because the draws of `normal` have a floor of 1e-12.
- To replay a fork, start at the seed of the root, and fork with the same labels. The field `seed` of a fork is only a name.

## A choice that a longer list does not move

`r.pick(items)` reads the length of the list, so a new item changes most of the choices. `stablePick(seed, items, keyOf)` gives each key a weight from the seed, and the largest weight wins:

```ts
stablePick(deriveSeed(7, "origin"), ["tall-row", "ladder", "half-wide"]);
```

- The order of the list does not change the choice.
- When a list gains an item, only the draws that the new item wins change. For `n` items, the share of those draws is approximately `1 / (n + 1)`. No form can make it 0: a new item takes the draws it wins.
- When a list loses an item, only the draws of that item change.
- A choice reads one hash for each item, so it costs O(n). `r.pick` costs O(1).

## A weighted random order

`plackettLuceOrder(seed, items, logWeightOf, keyOf)` gives a random order of a list with the Plackett-Luce law of the weights. It adds a Gumbel draw to the log-weight of each item, and it sorts from the largest sum (the Gumbel-max method):

```ts
plackettLuceOrder("feed-7", posts, (post) => Math.log(post.score), (post) => post.id);
```

- The first item is item `i` with the probability `w_i / sum(w)`. Each next item has the same law over the items that remain.
- The draw of an item comes from the stream `random(seed).fork(key)`. Thus a new item or a lost item does not change the order of the other items.
- An item with the log-weight `-Infinity` (the weight 0) comes last. Items with equal sums keep the order of the list.
- Each key occurs once. A log-weight of NaN or `+Infinity` is a `RangeError`.

## Open families of distributions

A closed list of size names cannot grow without a change to each corpus. A `DistributionSpec` names a family and its parameters, so a corpus can name any point of the family.

| Family | Parameters | Numbers |
| --- | --- | --- |
| `lognormal` | `mu`, `sigma` | above 0, with a long tail |
| `pareto` | `scale`, `shape` | `scale` or more, with a heavy tail |
| `zipf` | `n` (a number, 100,000,000 at most), `exponent` | the ranks from 1 to `n` |
| `beta` | `a`, `b` | from 0 to 1 |
| `mixture` | `parts`, each a spec with a `weight` (a number) | one value of one part |
| `recorded` | `values` | one of the recorded values |

```ts
import { random } from "@mark1russell7/rigor-generators";
import { sampler } from "@mark1russell7/rigor-generators/distributions";

const next = sampler({ family: "lognormal", mu: [1, 2], sigma: 0.5 }, random("widths"));
const widths = Array.from({ length: 100 }, () => next());
```

A parameter is a number or a range `[min, max]`. The count `n` of `zipf`, the weights of a `mixture` and the values of `recorded` take no range. `sampler` draws from a range once, so one sampler is one point of the family.

`Math.exp`, `Math.log` and `Math.pow` can give other results on another JavaScript engine. `dependsOnLibm` tells if a spec uses them. Only `recorded` does not, so write the numbers of the other families into a corpus when a corpus must match on each platform.

### Recorded tables

A corpus can draw real sizes. The entry `@mark1russell7/rigor-generators/recorded` has two tables. Each table has 100 midpoint quantiles of the recorded values, with its source, its license and its date. `recordedSpec` gives the spec of the family `recorded` for a table.

```ts
import { random } from "@mark1russell7/rigor-generators";
import { sampler } from "@mark1russell7/rigor-generators/distributions";
import { GIT_BLOB_BYTES, recordedSpec } from "@mark1russell7/rigor-generators/recorded";

const size = sampler(recordedSpec(GIT_BLOB_BYTES), random("files"));
size(); // the size of one file, in bytes
```

| Table | Values | Source | License |
| --- | --- | --- | --- |
| `DIAGRAM_BOX_AREA` | the areas of 9859 boxes of 293 real diagrams | the Ptolemy II models of the ELK model set | the Ptolemy II license. The field `notice` keeps its text |
| `GIT_BLOB_BYTES` | the sizes of 20751 files of one git tree | `microsoft/vscode` | MIT. The field `notice` keeps its text |

The tables keep the values of one measure, so a table gives no link between the width and the height of a box.

[`scripts/recorded-tables.ts`](https://github.com/mark1russell7/rigor/blob/main/scripts/recorded-tables.ts) rebuilds the numbers from the two sources. The script is in the repository, not in the npm package.

Each table is a sample, and it does not show a general law:

- `DIAGRAM_BOX_AREA` reads each model of `realworld/ptolemy/flattened`. One tool drew these diagrams, so a small set of icon sizes has a large share. It leaves out the 254 models of `realworld/ptolemy/hierarchical`, and 46 of these have no flattened model. It also leaves out the hand-made graphs of `tests`, `tickets` and `examples`.
- `GIT_BLOB_BYTES` reads each file of one tree, also the binary files. It leaves out 34 empty files. One repository is one project, so a table of another repository has other values.

The npm package holds the notice of each license, because the field `notice` is part of the build.

### The special functions

The families use `logGamma`, `logBeta`, `betaCdf`, `betaShares`, `normalCdf`, `normalQuantile` and `millsRatio`. Their home is [`@mark1russell7/rigor-statistics`](https://github.com/mark1russell7/rigor/tree/main/packages/statistics#readme), which exports them and describes them. That package depends on this one, so the source is in the entry `/probability` of this package.

## Input families and designs

An input family has named dimensions. A dimension has a list of `levels`, or a range from `min` to `max`. Each level of a list has the same probability. A range can also have one of these:

- a `distribution`, cut to the range,
- the `scale` `log`, so the logarithm of the value is uniform,
- `integer: true`, so each value is an integer from `min` to `max`.

A design gives points of the unit cube. `familyMap` takes coordinate `i` of a point to a value of dimension `i`.

| Design | Points | Property |
| --- | --- | --- |
| `randomDesign(n, d, r)` | `n` | independent uniform points |
| `latinHypercube(n, d, r)` | `n` | each column has one point in each of the `n` strata |
| `stratifiedDesign(strata, d, r)` | `strata^d` | one point in each cell of the grid |
| `saltelliDesign(n, d, r)` | `n * (d + 2)` | the matrices `a`, `b` and `ab[i]` of the Sobol indices |

```ts
import { random } from "@mark1russell7/rigor-generators";
import { familyPoints, latinHypercube } from "@mark1russell7/rigor-generators/designs";

const family = {
  name: "boxes",
  dimensions: [
    { name: "count", min: 1, max: 6, integer: true },
    { name: "width", min: 10, max: 1000, scale: "log" },
    { name: "area", min: 1, max: 50, distribution: { family: "lognormal", mu: 2, sigma: 1 } },
  ],
} as const;
const points = familyPoints(family, latinHypercube(200, 3, random("design")), random("family"));
```

A distribution of a dimension uses its `cdf` and its `quantile`, from `distributionOf`. The value of a coordinate `u` is the quantile of `u` in the probability of the range. Thus a Latin hypercube also gives one value in each stratum of the probability.

`remainderQuantile(d, done, p)` gives a quantile of the rest of a law after a done part: the quantile of `X - done`, given `X > done`. An example is the rest of the size of a job that did a part of its work. When no value of the law is above `done`, the rest is 0. Far in the tail, the function works on `survival` of the law, the probability above a value. So the rest keeps its digits there, for example for a job that ran 100 times its median size.

The map of a dimension uses `cdf`, so that its values stay the same between versions. In a far upper tail, `cdf` has few different values near 1, and so has the dimension. Where `cdf` is 1 at both ends of the range, the map uses `survival`.

`oneAtATimePoints(family, n, base, r)` gives points of the family, not of the unit cube. It gives one block of `n` points for each dimension. In a block, one dimension takes one value in each of `n` strata, and each other dimension keeps its value in `base`. A base value can be out of the range, for example 0 for a log dimension. Thus each block gives the law of one dimension, with the others held. The column of a dimension comes from `r.fork("column:" + name)`, thus a new dimension does not change the blocks of the others.

The parameters of a dimension come from `r.fork("dimension:" + name)`. The same seed gives the same points. For the same points of the unit cube, a new dimension does not change the values of the others. But a design of `d + 1` columns is not a design of `d` columns with one more column. Thus a new dimension changes the points of `randomDesign`, `latinHypercube`, `stratifiedDesign` and `saltelliDesign`. `oneAtATimePoints` keeps the values of the other dimensions.

For the mean of a sum of 3 inputs from 50 points, the Latin hypercube gives 0.00042 of the variance of the random design. A test holds the ratio below 1/1000.

### One space for a design, a covering array and a shrink

A dimension of levels can hold values of each type, for example the names of some strategies. The type of a point follows from its dimensions: `PointOf<typeof family.dimensions[number]>`.

`familyLevels(family, strata, r)` gives the levels of each dimension for `coveringRows`. A dimension with a range gets one value from the middle of each of `strata` equal parts of its probability.

```ts
import { random } from "@mark1russell7/rigor-generators";
import { coveringRows } from "@mark1russell7/rigor-generators/covering";
import { familyLevels, familyPoints, latinHypercube } from "@mark1russell7/rigor-generators/designs";

const family = {
  name: "layouts",
  dimensions: [
    { name: "strategy", levels: ["shelf", "skyline", "guillotine"] },
    { name: "count", min: 1, max: 1000, integer: true, scale: "log" },
  ],
} as const;
const points = familyPoints(family, latinHypercube(200, 2, random("design")), random("family"));
const rows = coveringRows(familyLevels(family, 4, random("family")), random("rows"));
```

### The outputs of a Saltelli design

`saltelliOutputs(design, model)` gives the output of a model for each row of a Saltelli design. `saltelliIndices` of `@mark1russell7/rigor-statistics` takes them and gives the Sobol indices of each dimension:

```ts
import { random } from "@mark1russell7/rigor-generators";
import { familyMap, saltelliDesign, saltelliOutputs } from "@mark1russell7/rigor-generators/designs";
import { saltelliIndices } from "@mark1russell7/rigor-statistics";

const point = familyMap(family, random("family"));
const rows = saltelliOutputs(saltelliDesign(4096, 2, random("design")), (unit) => cost(point(unit)));
const [strategy, count] = saltelliIndices(rows);
```

`mixColumn(a, b, i)` gives one matrix `ab[i]`. Use it when the matrices together use too much memory, or for rows with values of each type.

### Shrink a point that fails

`shrinkPoint` finds a smaller point of a family that still fails. Give it the family, the point and a function that gives `true` for a failure:

```ts
import { shrinkPoint } from "@mark1russell7/rigor-generators/shrink";

const shrunk = shrinkPoint(family, points[17]!, (point) => !check(point));
// shrunk.point, shrunk.steps, shrunk.checks, shrunk.exhausted
```

- The target of each dimension is the value of its range nearest to 0, or the first level of its list (`shrinkTarget`).
- With a `distribution`, the target and each value of the bisection are values that the distribution gives. The bisection is on the probability.
- When a parameter of the distribution is a range, the random source gives the parameter. Then the option `random` takes the source of `familyMap`. An example is `{ random: random("family") }`.
- A dimension of levels tries each level before the present one, in the order of the list. Put the simplest level first.
- A value of the first point that the distribution does not give stays until its dimension moves.
- In each round, each dimension first tries its target. Then a bisection on the scale of the dimension finds the edge of the failure.
- A bisection of a double stops within `tolerance` of the range (default `SHRINK_TOLERANCE`, 1e-6). A log dimension uses the range of its logarithm.
- The rounds continue until no dimension moves, or until `maxChecks` checks (default `SHRINK_CHECKS`, 1000). Then `exhausted` is `true`.
- `steps` records each move: the dimension, the value before and the value after. The keys of the point that are not dimensions stay.
- The shrink has no random draws. The same point and the same function give the same result.
- `shrinkPointAsync` takes a function that gives a promise, for example a check in a child process.

A first point that does not fail is a `RangeError`. A value out of its range and a value that is not a level are also a `RangeError`. In an integer dimension, a value that is not an integer is a `RangeError`.

## Covering arrays

A covering array of strength `t` has few rows, but each combination of `t` values of `t` different dimensions is in one row or more.
The default strength is 2, so each pair of values is in a row. A test of each row then finds each fault that 2 values cause together.

```ts
import { random } from "@mark1russell7/rigor-generators";
import { coveringRows, tupleCoverage } from "@mark1russell7/rigor-generators/covering";

const dimensions = { shape: ["rect", "circle", "polygon"], count: [1, 10, 100], edges: ["none", "few", "many"], spacing: [0, 4] };
const rows = coveringRows(dimensions, random(1).fork("pairwise"));
// 9 rows hold the 45 pairs. The full product has 54 rows.
tupleCoverage(rows, dimensions).share; // 1
```

- `coveringArray(levels, r, options)` gives the index of a level of each dimension. `coveringRows(dimensions, r, options)` gives the values by name.
- The option `strength` sets `t`. With fewer dimensions than `t`, the array is the full product.
- The algorithm is a greedy AETG. It makes `candidates` rows (the default is 50) for each row that it keeps.
- The arrays are small, but not always the smallest. The row count is at least the product of the `t` largest counts of levels.
- The draws come from `r`. The same dimensions, options and seed give the same rows.
- `tupleCoverage(rows, dimensions, { strength: t })` gives the share of the combinations that some rows hold, and the list of the missing combinations.
- A value of a row names the level that is the same value. Thus `1` and `"1"`, or two objects, are two levels. When no level is the same value, the value names the one level with the same text.
- A text of two levels is a `RangeError`. An object names a level only by identity. A row with no field for a dimension covers no combination with this dimension.
- The key of a missing combination is `area=x&aspect=y`. When two levels have the same text, each gets `#` and its index. A name with `=` or `&`, and a value with `&`, are in quotes.
- More than `COVERING_LIMIT` (10 million) combinations is a `RangeError`, not a long run. The count comes first, so the error needs no time and no memory.
- `combinations(k, t)` gives each set of `t` of the numbers from 0 to `k - 1`, in the lexical order.
- `productRows(dimensions)` gives each combination: the full product. The last dimension changes first.
- `matrixRows(dimensions, r, options)` gives the full product up to `limit` combinations (the default is 256). Above the limit, it gives the covering array of `coveringRows`.

### Constrained spaces

Some combinations cannot exist. For example, a fault of the kernel network does not exist in a test with one process.
The option `forbid` gives these combinations as rules.

```ts
const space = { env: ["process", "container", "vm"], fault: ["delay", "loss", "crash"], load: ["idle", "peak"] };
const forbid = [{ env: ["process"], fault: ["loss"] }];
const rows = coveringRows(space, random(1), { forbid });
// No row has the environment process with the fault loss.
tupleCoverage(rows, space, { forbid }); // share 1, infeasible 1
```

- A rule names one or more dimensions, with a list of values for each. A row breaks the rule when each named dimension has one of its values.
- `coveringRows`, `coveringArray` (with rules by index, `LevelRule`) and `matrixRows` give no row that breaks a rule.
- With rules, `tupleCoverage` counts only the combinations that a permitted row can hold. It gives `infeasible`, the count of the others.
- A combination can be infeasible also when no rule names it. For example, `{ a: [0], c: [0] }` and `{ b: [0], c: [1] }` together forbid `a=0` with `b=0`.
- With rules, a row that breaks a rule covers nothing. `tupleCoverage` gives `forbidden`, the count of these rows.
- `breaksRule(row, forbid)` tells if a row breaks a rule. Give the dimensions as the third argument when two levels have the same text. For example, `1` and `"1"` are then two levels.
- A rule with an unknown dimension or value, a rule with no dimension, and rules that permit no row are a `RangeError`.
- The check of each combination searches only the dimensions that the rules name. Many tight rules over many dimensions take more time.

### A subset of given rows

Sometimes only some rows can run: for example, only the cells that a rig can run. `coveringSubset` picks few of these rows.
The picked rows hold each combination that the given rows hold.

```ts
const space = { env: ["process", "container"], fault: ["delay", "cut"], load: ["idle", "peak"] };
const runnable = productRows(space).filter((row) => row.env === "container" || row.fault === "delay");
const picked = coveringSubset(runnable, space); // the indices of the picked rows, in the order of the pick
```

- The pick is greedy. Each step takes the row with the most open combinations for each unit of its cost.
- Of equal rows, the pick takes the first. The pick uses no draws, so the same input gives the same pick.
- The option `cost` gives the cost of each row, for example its minutes in CI. The default cost of each row is 1.
- With `forbid`, the pick does not take a row that breaks a rule.
- A greedy pick costs at most `H(n)` times the best pick. `n` is the count of the combinations of one row.

## The input of `fnv1a32`

The option `input` of `fnv1a32` selects the units that the hash reads. Use it to replace a local copy of FNV-1a with the same hashes.

| `input` | The hash reads | A copy with this form |
| --- | --- | --- |
| `"utf8"` (the default) | The bytes of `TextEncoder`. A lone surrogate becomes the bytes of U+FFFD. | `new TextEncoder().encode(text)` |
| `"utf16"` | Each UTF-16 code unit, one unit for each step. | `h ^= text.charCodeAt(i)` |
| `"wtf8"` | The UTF-8 bytes of each code point. A lone surrogate becomes its own 3 bytes. | A UTF-8 encoder over `for (const ch of text)` |

For a string without a lone surrogate, `"utf8"` and `"wtf8"` give the same hash.

## A content hash

`canonicalHash(value)` gives the SHA-256 digest of the canonical form of a value. Equal values give equal hashes, also when the keys of their objects have another order.

```ts
import { canonicalHash, canonicalJson, sha256Hex } from "@mark1russell7/rigor-generators/hash";

canonicalJson({ b: [1, undefined], a: "x" }); // '{"a":"x","b":[1,null]}'
canonicalHash({ b: 1, a: 2 }) === canonicalHash({ a: 2, b: 1 }); // true
sha256Hex("abc"); // "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
```

The default form of `canonicalJson` is RFC 8785 (JCS). Three options change it:

| Option | The default | The other value |
| --- | --- | --- |
| `form` | `"jcs"`: `NaN`, an infinite number and a lone surrogate cause a `RangeError` | `"json"`: the form of `JSON.stringify`, so these values become `null` or an escape |
| `bigint` | `"error"`: a `bigint` causes a `TypeError` | `"suffix"`: the digits and `n`, for example `12n`. This text is not JSON, so use it only for a key |
| `tags` | `"none"`: a `Date` gives its ISO text. A `RegExp`, a `Map` and a `Set` cause a `TypeError` | `"typed"`: a tag with the type and the value. This text is not JSON, so use it only for a key or a hash |

A program that signs documents can have a small canonical JSON of its own. It sorts the keys, writes no white space and refuses a value with no JSON text. For each JSON document, `canonicalJson` gives the same text, so the signatures stay valid. A property test holds the two equal. There are two differences:

- A string with a lone surrogate causes a `RangeError` in the default form. The form `"json"` writes the escape of `JSON.stringify`.
- `undefined` as the whole document gives `null`. A hole of an array gives `null` too, as in `JSON.stringify`.

Two more rules are the same in each form and each version, because a change of them changes a hash:

- A key whose `toJSON` gives `undefined` stays with the value `null`. `JSON.stringify` leaves such a key out.
- `undefined` in a `Map` or a `Set` gives `null`, also with `tags: "typed"`. Thus a set of `undefined` and a set of `null` have the same key.

The text of an error ends with the place of the value as a JSON Pointer, for example `/parts/3/name`. A deep value does not fill the stack.

By default, `canonicalJson` refuses each object that keeps its content out of its own keys. `JSON.stringify` writes such an object as `{}`, so two of them with other contents get the same hash:

- A `Map`, a `Set`, a `RegExp`, a `WeakMap`, a `WeakSet`, an `Error`, a `Promise`, an `ArrayBuffer` and a `DataView` cause a `TypeError`. Its text names the fix.
- A `Date` gives its ISO text through its `toJSON`. A boxed `Number`, `String` or `Boolean` gives its primitive value, as in `JSON.stringify`.
- A plain object, an array, an `arguments` object, a typed array and an instance of a class give their own enumerable keys.
- An array gives only its items. An array key with a name, and each symbol key, are not in the form, as in `JSON.stringify`.
- The type of an object comes from its internal slots. Thus a value from another realm, for example from `node:vm`, gets the same form.
- An object with its own `Symbol.toStringTag` needs a method `toJSON`. The form does not see private fields.

Before 0.2.0, the default wrote these objects as `{}`. From 0.2.0, a program that hashes one of them gets a `TypeError`. Use `tags: "typed"`, or give the object a method `toJSON`.

With `tags: "typed"`, two values that differ only in a `Date`, a `RegExp`, a `Map` or a `Set` get different keys:

```ts
const typed = { tags: "typed" } as const;
canonicalJson({ at: new Date(0), n: 12n }, typed); // '{"at":Date(0),"n":12n}'
canonicalJson(new Map([[2, "b"], [1, "a"]]), typed); // 'Map([1,"a"],[2,"b"])'
canonicalJson({ s: new Set(["b", "a"]), re: /a+/g }, typed); // '{"re":RegExp("/a+/g"),"s":Set("a","b")}'
```

- The entries of a `Map` and the items of a `Set` are in the order of their text. Thus the order of insertion does not change the key.
- With `"typed"`, the default of `bigint` is `"suffix"`. An explicit `bigint: "error"` keeps the `TypeError`.
- On a value with no `Date`, `RegExp`, `Map`, `Set` or `bigint`, the two values of `tags` give the same text.

The option `input` of `sha256Hex` has the values `"utf8"` and `"wtf8"` of `fnv1a32`. On Node, `sha256Hex` uses `node:crypto`. In a browser, it uses portable code with the same digests. `sha256Hex` is not for passwords.

### The hash of bytes, also in parts

`sha256Hex` also takes a `Uint8Array`. `createSha256()` gives a hash of bytes that come in parts, for example the chunks of an upload:

```ts
import { createSha256, sha256Hex } from "@mark1russell7/rigor-generators/hash";

sha256Hex(new TextEncoder().encode("abc")); // the digest of sha256Hex("abc")
const hash = createSha256();
for (const chunk of chunks) hash.update(chunk);
hash.digest(); // the digest of all the bytes, as 64 lowercase hex characters
```

- The digest of the parts is the digest of all the bytes in one part, for each cut. A property test holds this on Node and in the portable code.
- The hash keeps one block of 64 bytes, not the parts. Thus a large file needs little memory.
- An `update` or a `digest` after the digest causes an `Error`. A value that is not a `Uint8Array` causes a `TypeError`. A `Buffer` is a `Uint8Array`.

## The bytes of one import

The build has one file for each source file, and a bundler drops each file that a user does not import. The table gives the bytes of a bundle with one import, after esbuild with `minify`.

| Import | Bytes |
| --- | --- |
| `fnv1a32` | 903 |
| `random` | 4058 |
| `sha256Hex` | 3779 |
| `canonicalJson` | 5379 |

The test `tree-shake.test.ts` holds a limit for each row. It also holds that the recorded tables, with their license texts, are only in a bundle that imports them.

## Move from a copy of mulberry32

Each common form of mulberry32 gives the same numbers as `random(seed).next`: the first published form (`| 0` on the state) and the form with `>>> 0`. These also give the same values:

| Your code | This package |
| --- | --- |
| `min + Math.floor(next() * (max - min + 1))` | `r.int(min, max)` |
| `Math.floor(next() * n)` | `r.below(n)` |
| `next() < p` | `r.chance(p)` |
| `items[Math.floor(next() * items.length)]` | `r.pick(items)` |
| Box–Muller with `Math.max(next(), 1e-12)` and `cos` | `r.normal()` |
| `mulberry32(fnv1a32(\`${seed}:${step}\`))` | `random(seed).fork(step)` |

The tests of the package compare each form with the package, for many seeds. After a move, start your tests and compare your records: they stay byte-equal.

## License

MIT
