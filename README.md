# rigor

Shared libraries for measured work: seeded generators, statistics, gates, test generation, chaos and load.

Many engines make their own copies of these tools. The duplication atlas ([codeatlas](https://metrograph-labs.github.io/codeatlas/)) found the same seeded generator written by hand approximately 40 times, in more than 10 repositories. This monorepo keeps one tested copy of each tool. Each engine moves to it one function at a time, and its records stay byte-equal.

**Site:** https://mark1russell7.github.io/rigor/ (try the generator in the browser, the status and the releases).

## Packages

| Package | Versions | What it gives |
| --- | --- | --- |
| [`@mark1russell7/rigor-generators`](packages/generators) | [npm](https://www.npmjs.com/package/@mark1russell7/rigor-generators) | A seeded generator (mulberry32) and its draws: integers, picks, weights, shuffles, samples, normal and Gumbel values and named streams. Also families of distributions, designs over named dimensions, covering arrays (pairwise and of strength `t`), a shrink of a point that fails, canonical JSON (RFC 8785) and SHA-256. |
| [`@mark1russell7/rigor-statistics`](packages/statistics) | [npm](https://www.npmjs.com/package/@mark1russell7/rigor-statistics) | Quantiles, means and medians, bootstrap intervals, sign and permutation tests, Holm, Wilson, Sobol indices, Brier scores, noise floors and fits of laws. |
| [`@mark1russell7/rigor-bench`](packages/bench) | [npm](https://www.npmjs.com/package/@mark1russell7/rigor-bench) | The paired-time records of a bench, the order that turns each round, the time and limit verdicts against an A/A arm, and the budget verdict of one build. Also the determinism gate, the promotion test and the evidence of a speed claim. |
| [`@mark1russell7/rigor-testkit`](packages/testkit) | [npm](https://www.npmjs.com/package/@mark1russell7/rigor-testkit) | Test helpers: the code blocks of Markdown files as test cases, model-based tests, metamorphic relations, the capture of telemetry, scripted servers, and the plan and the pool of a test suite. |
| [`@mark1russell7/rigor-chaos`](packages/chaos) | [npm](https://www.npmjs.com/package/@mark1russell7/rigor-chaos) | Open-loop load schedules from a rate profile, seeded fault plans for a proxy, a measure of latency from the planned time, and a check of a history for linearizability, or of transactions for strict serializability. |
| [`@mark1russell7/rigor-proxy`](packages/proxy) | [npm](https://www.npmjs.com/package/@mark1russell7/rigor-proxy) | A TCP proxy that applies a fault plan to TCP, HTTP and WebSocket streams, and records each fault. |
| [`@mark1russell7/rigor-mutation`](packages/mutation) | [npm](https://www.npmjs.com/package/@mark1russell7/rigor-mutation) | Mutation tests with Stryker for each package: the Stryker config of each package or part, a score with a gate for each package, and a check of the disabled mutants. |

The roadmap is in [docs/ROADMAP.md](docs/ROADMAP.md). The win test that layout-contract, packing and highways share is in [docs/WIN-TEST.md](docs/WIN-TEST.md).

## Use

```sh
npm install @mark1russell7/rigor-generators
```

```ts
import { random, seedsFrom } from "@mark1russell7/rigor-generators";

for (const seed of seedsFrom(process.env.SEED, [1, 2, 3, 4, 5])) {
  const r = random(seed);
  const lanes = r.fork("lanes"); // a stream of its own for one part of the work
  const n = r.int(10, 1000); // 10 to 1000, both included
}
```

## Work in this repository

```sh
pnpm install
pnpm test
pnpm typecheck
node packages/site/src/build.ts --out dist   # the site, in packages/site/dist
```

CI does the tests, the typecheck, the conventions, the API reports and the STE lint on each pull request. The release workflow publishes each new version to npm (refer to [RELEASING.md](RELEASING.md)).

## License

MIT
