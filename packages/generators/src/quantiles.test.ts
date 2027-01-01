import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { betaCdf, betaShares, type BetaShares, logBeta, logGamma } from "./beta.ts";
import { sampler, type DistributionSpec } from "./distributions.ts";
import { normalCdf, normalQuantile } from "./normal.ts";
import { type Distribution, distributionOf, remainderQuantile } from "./quantiles.ts";
import { random, seedOf } from "./random.ts";
import { GIT_BLOB_BYTES, recordedSpec } from "./recorded.ts";

const relative = (got: number, want: number): number => Math.abs(got - want) / Math.abs(want);
const grid = Array.from({ length: 999 }, (_, i) => (i + 1) / 1000);

const CONTINUOUS: readonly DistributionSpec[] = [
  { family: "lognormal", mu: 1, sigma: 0.5 },
  { family: "lognormal", mu: -2, sigma: 2 },
  { family: "pareto", scale: 2, shape: 3 },
  { family: "pareto", scale: 0.5, shape: 0.7 },
  { family: "beta", a: 2, b: 5 },
  { family: "beta", a: 0.5, b: 0.5 },
  { family: "beta", a: 0.3, b: 4 },
  { family: "mixture", parts: [{ weight: 3, part: { family: "lognormal", mu: 0, sigma: 1 } }, { weight: 1, part: { family: "pareto", scale: 5, shape: 2 } }] },
];

describe("the log of the gamma function", () => {
  it("equals the log of a factorial at each whole number, to a relative error of 1e-14", () => {
    let factorial = 1;
    for (let n = 1; n <= 30; n++) {
      if (n > 1) factorial *= n - 1;
      const got = logGamma(n);
      const want = Math.log(factorial);
      expect(want === 0 ? Math.abs(got) : relative(got, want), String(n)).toBeLessThan(1e-14);
    }
  });

  it("equals the closed forms at one half, and the reflection formula below one half", () => {
    expect(relative(logGamma(0.5), 0.5 * Math.log(Math.PI))).toBeLessThan(1e-14);
    expect(relative(logGamma(1.5), Math.log(Math.sqrt(Math.PI) / 2))).toBeLessThan(1e-13);
    // Gamma(1/4) Gamma(3/4) = pi times the square root of 2.
    expect(relative(logGamma(0.25) + logGamma(0.75), Math.log(Math.PI * Math.SQRT2))).toBeLessThan(1e-14);
    expect(relative(logGamma(100), 359.13420536957539878)).toBeLessThan(1e-14);
  });

  it("has the domain above 0, as its doc tells", () => {
    expect([logGamma(0), logGamma(Number.NaN), logGamma(-0.5)]).toEqual([Number.POSITIVE_INFINITY, Number.NaN, Number.NaN]);
  });
});

describe("the beta cumulative distribution", () => {
  it("equals the closed forms", () => {
    for (const x of [0.01, 0.2, 0.5, 0.77, 0.99]) {
      expect(betaCdf(x, 1, 1)).toBeCloseTo(x, 14);
      expect(betaCdf(x, 2, 2)).toBeCloseTo(3 * x * x - 2 * x ** 3, 14);
      expect(betaCdf(x, 3, 1)).toBeCloseTo(x ** 3, 14);
      expect(betaCdf(x, 1, 4)).toBeCloseTo(1 - (1 - x) ** 4, 14);
    }
    expect(betaCdf(0, 2, 3)).toBe(0);
    expect(betaCdf(1, 2, 3)).toBe(1);
  });
});

describe("the parameters of the beta law", () => {
  it("refuses a parameter that is not a finite number above 0, also where the point gives the share", () => {
    const { NaN: nan, POSITIVE_INFINITY: inf } = Number;
    for (const bad of [0, -1, nan, inf]) {
      for (const [a, b] of [[bad, 2], [2, bad]] as const) {
        for (const x of [0, 0.5, 1]) expect(() => betaShares(x, 1 - x, a, b), `${x}, ${a}, ${b}`).toThrow(/^betaShares: a and b are finite numbers above 0/);
        for (const x of [-1, 0.5, 2]) expect(() => betaCdf(x, a, b), `${x}, ${a}, ${b}`).toThrow(/^betaCdf: a and b are finite numbers above 0/);
      }
    }
    expect(betaCdf(nan, 2, 3)).toBeNaN();
  });

  it("refuses a parameter that is too small for a share with digits, in place of NaN", () => {
    expect(() => betaShares(0.3, 0.7, 1e-300, 1)).toThrow(/too far from 1/);
    // The absolute error of a small parameter stays below 1e-14: the share below 0.5 is 1 less approximately a log(2) of the share above.
    for (const a of [1e-3, 1e-6, 1e-9]) expect(Math.abs(betaCdf(0.5, a, 1) - 0.5 ** a)).toBeLessThan(1e-14);
  });
});

describe("the log of the beta function", () => {
  it("equals the closed forms and the sum of logGamma at small arguments, and is symmetric", () => {
    expect(relative(logBeta(2, 3), Math.log(1 / 12))).toBeLessThan(1e-14);
    expect(relative(logBeta(0.5, 0.5), Math.log(Math.PI))).toBeLessThan(1e-14);
    expect(relative(logBeta(10, 20), logGamma(10) + logGamma(20) - logGamma(30))).toBeLessThan(1e-13);
    expect(relative(logBeta(12.5, 300), logGamma(12.5) + logGamma(300) - logGamma(312.5))).toBeLessThan(1e-13);
    expect(logBeta(3, 40)).toBe(logBeta(40, 3));
  });

  // B(a, b + 1) = B(a, b) b / (a + b), and B(1, b) = 1 / b. The sum of logGamma loses all digits of these steps near 1e12.
  it.each([10, 1e3, 1e6, 1e9, 1e12, 1e13])("keeps the digits of the steps at b of %s", (b) => {
    expect(relative(logBeta(1, b), -Math.log(b))).toBeLessThan(1e-15);
    for (const a of [0.5, 20, 1e4]) {
      const step = logBeta(a, b + 1) - logBeta(a, b);
      expect(Math.abs(step - Math.log1p(-a / (a + b)))).toBeLessThan(1e-15 * Math.max(1, Math.abs(logBeta(a, b))));
    }
  });
});

describe("the shares of the beta law", () => {
  it("gives the two shares, betaCdf as the share below, and the shares of the swapped law", () => {
    for (const [a, b] of [[2, 3], [0.5, 7], [40, 0.3]] as const) {
      for (const x of [0.01, 0.3, 0.5, 0.9, 0.999]) {
        const shares = betaShares(x, 1 - x, a, b);
        expect(shares.below).toBe(betaCdf(x, a, b));
        expect(shares.below + shares.above).toBeCloseTo(1, 15);
        expect(relative(betaShares(1 - x, x, b, a).above, shares.below)).toBeLessThan(1e-13);
      }
    }
    expect(betaShares(0, 1, 2, 3)).toEqual({ below: 0, above: 1 });
    expect(betaShares(1, 0, 2, 3)).toEqual({ below: 1, above: 0 });
  });

  it("keeps the digits of the distance of a point near 1", () => {
    // The law with b of 1 has the share x^a below x. Thus the share above is -expm1(a log1p(-y)).
    for (const y of [1e-9, 1e-15, 1e-20]) {
      expect(relative(betaShares(1 - y, y, 3, 1).above, -Math.expm1(3 * Math.log1p(-y)))).toBeLessThan(1e-12);
      expect(relative(betaShares(y, 1 - y, 1, 2.5).below, -Math.expm1(2.5 * Math.log1p(-y)))).toBeLessThan(1e-12);
    }
    // betaCdf gets only x, so it cannot keep these digits.
    expect(1 - betaCdf(1 - 1e-20, 3, 1)).toBe(0);
  });

  it("refuses a point out of the law and a pair whose sum is not 1", () => {
    expect(() => betaShares(-0.1, 1.1, 2, 3)).toThrow(RangeError);
    expect(() => betaShares(0.3, 0.6, 2, 3)).toThrow(RangeError);
    expect(() => betaShares(Number.NaN, 0.5, 2, 3)).toThrow(RangeError);
  });

  /** The Cornish-Fisher series of the quantile of the Student t law, to the power -4 of the degrees of freedom. */
  const tSeries = (p: number, df: number): number => {
    const z = normalQuantile(p);
    const terms = [
      (z ** 3 + z) / 4,
      (5 * z ** 5 + 16 * z ** 3 + 3 * z) / 96,
      (3 * z ** 7 + 19 * z ** 5 + 17 * z ** 3 - 15 * z) / 384,
      (79 * z ** 9 + 776 * z ** 7 + 1482 * z ** 5 - 1920 * z ** 3 - 945 * z) / 92160,
    ];
    return terms.reduce((sum, term, at) => sum + term / df ** (at + 1), z);
  };

  // The beta law of t^2 / (df + t^2), with a of 0.5 and b of df / 2, gives the shares of the Student t law.
  // Before the fraction of TOMS 708, the share above lost digits in proportion to df (5.5e-8 at df 1e9).
  it.each([1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12])("gives the shares of the Student t law at df %s, against the Cornish-Fisher series", (df) => {
    for (const p of [0.5 + 1e-9, 0.5 + 1e-7, 0.6, 0.7]) {
      const square = tSeries(p, df) ** 2;
      expect(relative(betaShares(square / (df + square), df / (df + square), 0.5, df / 2).below, 2 * p - 1)).toBeLessThan(1e-13);
    }
    for (const p of [0.9, 0.975, 0.999, 1 - 1e-6, 1 - 1e-9]) {
      const square = tSeries(p, df) ** 2;
      expect(relative(betaShares(square / (df + square), df / (df + square), 0.5, df / 2).above, 2 * (1 - p))).toBeLessThan(1e-13);
    }
  });

  // For an integer a, the share above x is y^b times a finite sum of positive terms: sum over k below a of Gamma(b + k) / (Gamma(b) k!) x^k.
  it.each([1, 2, 5, 20, 100])("gives the share above at a of %s and a large b, against the finite sum", (a) => {
    for (const b of [1e5, 1e7, 1e9, 1e11]) {
      for (const spread of [0.5, 2, 8, 32]) {
        const x = (a + spread * Math.sqrt(a)) / b;
        let term = 1;
        let sum = 1;
        for (let k = 1; k < a; k++) {
          term *= ((b + k - 1) * x) / k;
          sum += term;
        }
        expect(relative(betaShares(x, 1 - x, a, b).above, Math.exp(b * Math.log1p(-x)) * sum)).toBeLessThan(1e-12);
      }
    }
  });

  // For integers a and b, the share below x is P(K >= a) for K of the binomial law of a + b - 1 trials.
  // The terms of the binomial law come from their ratios, from the mode, and the sum of all terms divides them. Thus the reference needs no front factor.
  const binomialShares = (a: number, b: number, x: number): BetaShares => {
    const n = a + b - 1;
    const odds = x / (1 - x);
    const mode = Math.floor((n + 1) * x);
    const terms = new Float64Array(n + 1);
    terms[mode] = 1;
    for (let k = mode; k < n; k++) terms[k + 1] = terms[k]! * ((n - k) / (k + 1)) * odds;
    for (let k = mode; k > 0; k--) terms[k - 1] = terms[k]! * (k / (n - k + 1)) / odds;
    let below = 0;
    let above = 0;
    for (let k = 0; k <= n; k++) {
      if (k >= a) below += terms[k]!;
      else above += terms[k]!;
    }
    return { below: below / (below + above), above: above / (below + above) };
  };

  it.each([[150, 150], [200, 300], [500, 2000], [1000, 1000], [3000, 700], [5000, 20000]] as const)(
    "gives both shares of the law of a %s and b %s near the mean and in the tails, against the binomial law",
    (a, b) => {
      const mean = a / (a + b);
      const deviation = Math.sqrt((a * b) / ((a + b) ** 2 * (a + b + 1)));
      for (const k of [-8, -4, -2, -1, -0.3, 0, 0.3, 1, 2, 4, 8]) {
        const x = mean + k * deviation;
        const shares = betaShares(x, 1 - x, a, b);
        const reference = binomialShares(a, b, x);
        expect(relative(shares.below, reference.below)).toBeLessThan(1e-12);
        expect(relative(shares.above, reference.above)).toBeLessThan(1e-12);
      }
    },
  );

  // The symmetric law has I_x(a, a) = I_{4xy}(a, 1/2) / 2 for x below 1/2. The right side has a small parameter, so it uses the continued fraction.
  // The point 1 - 2x is exact for x from 1/4 to 1/2. Thus both sides get the same point.
  it.each([150, 1e3, 1e5, 1e7, 1e9, 1e11, 1e13])("gives the shares of the symmetric law of a %s, against the law of a and 1/2", (a) => {
    expect(relative(betaShares(0.5, 0.5, a, a).below, 0.5)).toBeLessThan(1e-15);
    const deviation = 0.5 / Math.sqrt(2 * a + 1);
    for (const k of [30, 8, 3, 1, 0.1]) {
      const x = 0.5 - k * deviation;
      if (!(x > 0.25)) continue;
      const reference = betaShares(4 * x * (1 - x), (1 - 2 * x) ** 2, a, 0.5).below / 2;
      expect(relative(betaShares(x, 1 - x, a, a).below, reference)).toBeLessThan(1e-12);
    }
  });
});

describe("the quantile of each continuous family", () => {
  for (const spec of CONTINUOUS) {
    it(`goes back to u through the cdf, and back to x through the quantile: ${JSON.stringify(spec)}`, () => {
      const d = distributionOf(spec, random("round-trip"));
      let worst = 0;
      for (const u of grid) {
        const x = d.quantile(u);
        expect(Math.abs(d.cdf(x) - u)).toBeLessThan(1e-12);
        worst = Math.max(worst, relative(d.quantile(d.cdf(x)), x));
      }
      expect(worst).toBeLessThanOrEqual(1e-9);
    });
  }
});

describe("the point of the family", () => {
  it("draws the parameters as sampler does, so the Pareto and Zipf quantiles of r.next() are the sampler draws", () => {
    for (const spec of [
      { family: "pareto", scale: [1, 3], shape: [1, 4] },
      { family: "zipf", n: 40, exponent: [0.5, 1.5] },
    ] as const satisfies readonly DistributionSpec[]) {
      const r = random("same-point");
      const d = distributionOf(spec, r);
      const next = sampler(spec, random("same-point"));
      for (let i = 0; i < 2000; i++) expect(d.quantile(r.next())).toBe(next());
    }
  });

  it("matches the sampler draws in distribution (the Kolmogorov distance)", () => {
    for (const spec of CONTINUOUS) {
      const n = 20_000;
      const next = sampler(spec, random("ks"));
      const d = distributionOf(spec, random("ks"));
      const xs = Array.from({ length: n }, () => next()).sort((a, b) => a - b);
      let distance = 0;
      xs.forEach((x, i) => {
        const f = d.cdf(x);
        distance = Math.max(distance, Math.abs(f - i / n), Math.abs(f - (i + 1) / n));
      });
      // The 0.001 critical value of the distance for 20 000 draws is 1.95 / sqrt(20 000) = 0.0138.
      expect(distance, JSON.stringify(spec)).toBeLessThan(0.0138);
    }
  });
});

describe("the quantile of a mixture with an infinite part", () => {
  const wide: DistributionSpec = {
    family: "mixture",
    parts: [{ weight: 1, part: { family: "lognormal", mu: 0, sigma: 1 } }, { weight: 1e-3, part: { family: "pareto", scale: 1, shape: 1e-3 } }],
  };

  it("is finite when the mixture reaches the probability at a finite value", () => {
    const d = distributionOf(wide, random(1));
    // The Pareto part has the quantile Infinity at 0.6, because 0.4^(-1000) is above the largest double.
    expect(distributionOf({ family: "pareto", scale: 1, shape: 1e-3 }, random(1)).quantile(0.6)).toBe(Number.POSITIVE_INFINITY);
    for (const u of [0.51, 0.6, 0.9, 0.998]) {
      const x = d.quantile(u);
      expect(Number.isFinite(x), `${u}`).toBe(true);
      expect(Math.abs(d.cdf(x) - u), `${u}`).toBeLessThan(1e-12);
      const y = d.survivalQuantile(1 - u);
      expect(relative(y, x), `${u}`).toBeLessThan(1e-9);
    }
  });

  it("is Infinity when no double reaches the probability", () => {
    const d = distributionOf(wide, random(1));
    expect(d.cdf(Number.MAX_VALUE)).toBeLessThan(0.9996);
    expect([d.quantile(0.9996), d.quantile(1), d.survivalQuantile(0)]).toEqual([Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY]);
  });

  it("is found below 0 too, for a recorded part with a negative value", () => {
    const d = distributionOf({ family: "mixture", parts: [{ weight: 9, part: { family: "recorded", values: [-5, -4] } }, { weight: 1, part: { family: "pareto", scale: 1, shape: 1e-3 } }] }, random(1));
    expect(d.quantile(0.8)).toBe(-4);
    expect(d.quantile(0.92)).toBeGreaterThan(1);
  });
});

describe("the discrete families", () => {
  it("gives the smallest value whose cdf is u or more", () => {
    const zipf = distributionOf({ family: "zipf", n: 4, exponent: 0 }, random(1));
    expect([0, 0.25, 0.2500001, 0.5, 0.99, 1].map((u) => zipf.quantile(u))).toEqual([1, 1, 2, 2, 4, 4]);
    expect(zipf.cdf(2.5)).toBe(0.5);
    expect(zipf.discrete).toBe(true);
    const recorded = distributionOf({ family: "recorded", values: [5, 1, 3, 3] }, random(1));
    expect([0, 0.25, 0.26, 0.75, 0.76, 1].map((u) => recorded.quantile(u))).toEqual([1, 1, 3, 3, 5, 5]);
    expect([0, 1, 3, 4, 5].map((x) => recorded.cdf(x))).toEqual([0, 0.25, 0.75, 0.75, 1]);
  });

  it("refuses u outside 0 to 1", () => {
    const d = distributionOf({ family: "beta", a: 2, b: 2 }, random(1));
    expect(() => d.quantile(-0.1)).toThrow(RangeError);
    expect(() => d.quantile(Number.NaN)).toThrow(RangeError);
  });
});

describe("the probability above a value", () => {
  const DISCRETE: readonly DistributionSpec[] = [
    { family: "zipf", n: 40, exponent: 1.1 },
    { family: "zipf", n: 60, exponent: 20 },
    { family: "recorded", values: [5, 1, 3, 3, 9, 2, 7] },
    { family: "mixture", parts: [{ weight: 1, part: { family: "zipf", n: 9, exponent: 1 } }, { weight: 2, part: { family: "recorded", values: [2, 4, 11] } }] },
  ];

  it("is 1 less the cdf, and survivalQuantile gives the value of quantile at 1 less the probability", async () => {
    await fc.assert(
      fc.property(fc.constantFrom(...CONTINUOUS), fc.double({ min: 0.001, max: 0.999, noNaN: true }), (spec, s) => {
        const d = distributionOf(spec, random(1));
        const x = d.survivalQuantile(s);
        return Math.abs(d.survival(x) + d.cdf(x) - 1) < 1e-14 && relative(d.survival(x), s) < 1e-9 && relative(x, d.quantile(1 - s)) < 1e-9;
      }),
      { seed: seedOf("survival body"), numRuns: 500 },
    );
  });

  it("keeps the digits of a small probability: survival gives back the probability of survivalQuantile", async () => {
    // A beta law ends at 1, and the doubles near 1 have a step of 1.1e-16. So the beta laws are not in this test.
    const tailed = CONTINUOUS.filter((spec) => spec.family !== "beta");
    await fc.assert(
      fc.property(fc.constantFrom(...tailed), fc.double({ min: -280, max: 0, noNaN: true }), (spec, exponent) => {
        const d = distributionOf(spec, random(1));
        const s = 10 ** exponent;
        const x = d.survivalQuantile(s);
        // The survival of a pareto law with the shape 0.7 reaches 1e-280 at 1e400, and that is not a double.
        return x === Number.POSITIVE_INFINITY ? s < 1e-200 : relative(d.survival(x), s) < 1e-11;
      }),
      { seed: seedOf("survival tail"), numRuns: 500 },
    );
  });

  it("finds each value of a discrete law from its own probability, and the next value from a probability below it", () => {
    for (const spec of DISCRETE) {
      const d = distributionOf(spec, random(1));
      const values = Array.from({ length: 61 }, (_, i) => i).filter((x) => x > 0 && d.survival(x) < d.survival(x - 1));
      expect(values.length).toBeGreaterThan(5);
      expect(d.survivalQuantile(1)).toBe(values[0]);
      expect(d.survivalQuantile(0)).toBe(values.at(-1));
      values.forEach((x, i) => {
        expect(d.survivalQuantile(d.survival(x)), `${JSON.stringify(spec)} ${x}`).toBe(x);
        if (i > 0) expect(d.survivalQuantile((d.survival(values[i - 1]!) + d.survival(x)) / 2), `${JSON.stringify(spec)} ${x}`).toBe(x);
      });
    }
  });

  it("gives the exact counts of a recorded law and the exact weights of a zipf law", () => {
    const recorded = distributionOf({ family: "recorded", values: [5, 1, 3, 3] }, random(1));
    expect([0, 1, 2, 3, 4, 5, 6].map((x) => recorded.survival(x))).toEqual([1, 0.75, 0.75, 0.25, 0.25, 0, 0]);
    expect([0, 0.2, 0.25, 0.5, 0.75, 0.76, 1].map((s) => recorded.survivalQuantile(s))).toEqual([5, 5, 3, 3, 1, 1, 1]);
    const zipf = distributionOf({ family: "zipf", n: 4, exponent: 0 }, random(1));
    expect([0, 1, 2.5, 3, 4, 9].map((x) => zipf.survival(x))).toEqual([1, 0.75, 0.5, 0.25, 0, 0]);
    expect([0, 0.24, 0.25, 0.5, 0.74, 0.75, 1].map((s) => zipf.survivalQuantile(s))).toEqual([4, 4, 3, 2, 2, 1, 1]);
  });

  it("gives the ends of each law, and the point of a lognormal law with no spread", () => {
    const at = (spec: DistributionSpec): number[] => {
      const d = distributionOf(spec, random(1));
      return [d.survival(-1), d.survival(0), d.survivalQuantile(1), d.survivalQuantile(0)];
    };
    expect(at({ family: "lognormal", mu: 1, sigma: 0.5 })).toEqual([1, 1, 0, Number.POSITIVE_INFINITY]);
    expect(at({ family: "pareto", scale: 2, shape: 3 })).toEqual([1, 1, 2, Number.POSITIVE_INFINITY]);
    expect(at({ family: "beta", a: 2, b: 5 })).toEqual([1, 1, 0, 1]);
    const beta = distributionOf({ family: "beta", a: 2, b: 5 }, random(1));
    expect([beta.survival(1), beta.survival(2)]).toEqual([0, 0]);
    const point = distributionOf({ family: "lognormal", mu: 0, sigma: 0 }, random(1));
    expect([0.5, 1, 2].map((x) => point.survival(x))).toEqual([1, 0, 0]);
    expect([0, 0.5, 1].map((s) => point.survivalQuantile(s))).toEqual([1, 1, 1]);
  });

  it("gives NaN for NaN in the cdf and the survival of each family", () => {
    const point: DistributionSpec = { family: "lognormal", mu: 0, sigma: 0 };
    for (const spec of [...CONTINUOUS, ...DISCRETE, point]) {
      const d = distributionOf(spec, random(1));
      expect([d.cdf(Number.NaN), d.survival(Number.NaN)], JSON.stringify(spec)).toEqual([Number.NaN, Number.NaN]);
    }
  });

  it("gives NaN for NaN where the cdf does, and refuses a probability outside 0 to 1", () => {
    for (const spec of [...CONTINUOUS, ...DISCRETE]) {
      const d = distributionOf(spec, random(1));
      expect(Number.isNaN(d.survival(Number.NaN)), JSON.stringify(spec)).toBe(Number.isNaN(d.cdf(Number.NaN)));
      for (const s of [-0.1, 1.1, Number.NaN]) expect(() => d.survivalQuantile(s), JSON.stringify(spec)).toThrow(RangeError);
    }
  });
});

describe("the quantile of the remainder after a done part", () => {
  it("gives the closed form of a pareto law: the rest above t is a pareto law with the scale t", () => {
    const shape = 1.5;
    const d = distributionOf({ family: "pareto", scale: 2, shape }, random(1));
    // From a done part of 1e11, cdf(done) rounds to 1. The probability above done keeps its digits.
    for (const done of [2, 3, 10, 100, 1e5, 1e9, 1e11, 1e60]) {
      for (const p of [0, 0.1, 0.5, 0.9, 0.999]) {
        const want = done / Math.pow(1 - p, 1 / shape) - done;
        const got = remainderQuantile(d, done, p);
        // The rest is a difference of two values near done. So its error is relative to done.
        expect(Math.abs(got - want) / (done + want), `${done} ${p}`).toBeLessThan(1e-12);
      }
    }
  });

  it("gives the values of a recorded law above the done part, less that part", () => {
    const d = distributionOf({ family: "recorded", values: [1, 2, 3, 4, 5] }, random(1));
    expect([0, 0.5, 1].map((p) => remainderQuantile(d, 2.5, p))).toEqual([0.5, 1.5, 2.5]);
    expect([0, 0.5, 1].map((p) => remainderQuantile(d, 0, p))).toEqual([0, 0.5, 1].map((p) => d.quantile(p)));
    expect(remainderQuantile(d, 4.5, 0.5)).toBe(0.5);
    expect(remainderQuantile(d, 5, 0.5)).toBe(0);
    expect(remainderQuantile(d, 50, 0.9)).toBe(0);
    // With 30 values, p 0.8 is the rank 24. This probability is not in the tail, so the double of 1 - 0.8 has no part in the rank.
    const ranks = distributionOf({ family: "recorded", values: Array.from({ length: 30 }, (_, i) => i + 1) }, random(1));
    expect([0.1, 0.2, 0.7, 0.8, 0.9].map((p) => remainderQuantile(ranks, 0, p))).toEqual([3, 6, 21, 24, 27]);
    // In a long list, the last values are far in the tail. The least rest is 1 there too, and the median of the last 4 is the second.
    const long = distributionOf({ family: "recorded", values: Array.from({ length: 5000 }, (_, i) => i + 1) }, random(1));
    expect([0, 0.5, 1].map((p) => remainderQuantile(long, 4996, p))).toEqual([1, 2, 4]);
    // Of the last 5 values and of the last 4, each step of p is one rank. No tie goes to the next value.
    expect([0.2, 0.4, 0.6, 0.8, 1].map((p) => remainderQuantile(long, 4995, p))).toEqual([1, 2, 3, 4, 5]);
    expect([0.25, 0.5, 0.75, 1].map((p) => remainderQuantile(long, 4996, p))).toEqual([1, 2, 3, 4]);
    for (let last = 1; last <= 4; last++) for (let rank = 1; rank <= last; rank++) expect(remainderQuantile(long, 5000 - last, rank / last), `${rank} of ${last}`).toBe(rank);
    // Near p 1, the room for a tie is below 1 - p. The survival of this law after the rank 5 is 2.87e-16, so these two probabilities give the rank 6.
    const steep = distributionOf({ family: "zipf", n: 60, exponent: 20 }, random(1));
    expect([1 - 2 ** -53, 1 - 2 ** -52, 1 - 2 ** -51].map((p) => remainderQuantile(steep, 0, p))).toEqual([6, 6, 5]);
  });

  it("gives the closed form of a lognormal law, from the probability above the done part", () => {
    const [mu, sigma] = [1, 0.5];
    const d = distributionOf({ family: "lognormal", mu, sigma }, random(1));
    for (const z of [-3, -1, 0, 1, 2.5]) {
      const done = Math.exp(mu + sigma * z);
      for (const p of [0.01, 0.1, 0.5, 0.9, 0.999]) {
        // The share 1 - p of the probability above done is above the quantile. The normal law is symmetric.
        const want = Math.exp(mu - sigma * normalQuantile((1 - p) * normalCdf(-z))) - done;
        expect(Math.abs(remainderQuantile(d, done, p) - want) / (done + want), `${z} ${p}`).toBeLessThan(1e-9);
      }
    }
  });

  it("stays finite where the probability above the done part is near the smallest double", () => {
    const mixed = { family: "mixture", parts: [{ weight: 1, part: { family: "pareto", scale: 1, shape: 3 } }, { weight: 1, part: { family: "lognormal", mu: 1, sigma: 1 } }] } as const;
    const ends = [
      { d: distributionOf({ family: "pareto", scale: 1, shape: 3 }, random(1)), from: 1e106 },
      { d: distributionOf({ family: "lognormal", mu: 1, sigma: 1 }, random(1)), from: Math.exp(1 + 38) },
      { d: distributionOf(mixed, random(1)), from: 1e106 },
    ];
    for (const { d, from } of ends) {
      let least = 0;
      for (let done = from; d.survival(done) > 0; done *= 1.01) {
        least = d.survival(done);
        for (const p of [0, 0.5, 0.9, 1 - 2 ** -53]) expect(remainderQuantile(d, done, p), `${d.family} ${done} ${p}`).toBeLessThan(Infinity);
        expect(remainderQuantile(d, done, 0) / done, `${d.family} ${done}`).toBeLessThan(0.5);
        expect(remainderQuantile(d, done, 1)).toBe(Infinity);
      }
      // The steps came to the last probabilities above 0.
      expect(least).toBeLessThan(1e-320);
    }
  });

  it("keeps the share p of the probability far in the tail of a lognormal law, to 37 standard deviations", () => {
    for (const sigma of [0.1, 1, 2]) {
      const d = distributionOf({ family: "lognormal", mu: 1, sigma }, random(1));
      for (const z of [5, 8, 8.5, 12, 25, 37]) {
        const done = Math.exp(1 + sigma * z);
        for (const p of [0.1, 0.5, 0.9]) {
          const rest = remainderQuantile(d, done, p);
          expect(rest, `${sigma} ${z} ${p}`).toBeGreaterThan(0);
          expect(relative(d.survival(done + rest) / d.survival(done), 1 - p), `${sigma} ${z} ${p}`).toBeLessThan(1e-10);
        }
      }
    }
  });

  it("gives the closed form far in the tail of a mixture of two pareto laws with one shape", () => {
    // The mixture is, above both scales, a pareto law with the scale (w1 s1^a + w2 s2^a)^(1/a). The rest above done does not depend on the scale.
    const shape = 3;
    const pareto = (scale: number): DistributionSpec => ({ family: "pareto", scale, shape });
    const d = distributionOf({ family: "mixture", parts: [{ weight: 3, part: pareto(1) }, { weight: 1, part: pareto(5) }] }, random(1));
    for (const done of [10, 1e6, 1e30]) {
      for (const p of [0.1, 0.5, 0.99]) {
        const want = done * Math.expm1(-Math.log1p(-p) / shape);
        expect(Math.abs(remainderQuantile(d, done, p) - want) / (done + want), `${done} ${p}`).toBeLessThan(1e-13);
      }
    }
  });

  it("keeps small steps of p at the low end of a law", () => {
    // Below the done part 0, the law is the full law. A p of 1e-20 is below the step of the doubles near 1.
    const d = distributionOf({ family: "lognormal", mu: 0, sigma: 1 }, random(1));
    for (const p of [1e-20, 1e-5, 0.3]) expect(remainderQuantile(d, 0, p)).toBe(d.quantile(p));
  });

  it("gives the closed forms of a beta law with a or b equal to 1", () => {
    for (const shape of [0.5, 1, 3]) {
      const low = distributionOf({ family: "beta", a: 1, b: shape }, random(1));
      const high = distributionOf({ family: "beta", a: shape, b: 1 }, random(1));
      for (const done of [0, 0.2, 0.7, 0.95, 0.9999]) {
        for (const p of [0.01, 0.5, 0.9]) {
          // With a = 1, the probability above x is (1 - x)^b. With b = 1, the probability below x is x^a.
          expect(Math.abs(remainderQuantile(low, done, p) - (1 - done) * (1 - (1 - p) ** (1 / shape))), `b ${shape} ${done} ${p}`).toBeLessThan(1e-9);
          const below = done ** shape;
          expect(Math.abs(remainderQuantile(high, done, p) - ((below + p * (1 - below)) ** (1 / shape) - done)), `a ${shape} ${done} ${p}`).toBeLessThan(1e-9);
        }
      }
    }
  });

  it("gives the exact rank of a zipf law, from the sum of the weights above the done part", () => {
    // The cdf of the steep law rounds to 1 from the rank 7. The sum here has only the weights above the done part.
    for (const [n, exponent] of [[40, 1.1], [60, 20]] as const) {
      const d = distributionOf({ family: "zipf", n, exponent }, random(1));
      for (const done of [0, 1, 2.5, 17, 39, n]) {
        const above = Array.from({ length: n }, (_, i) => i + 1).filter((rank) => rank > done);
        const total = above.reduce((sum, rank) => sum + rank ** -exponent, 0);
        for (const p of [0.013, 0.31, 0.57, 0.93]) {
          let sum = 0;
          const rank = above.find((k) => (sum += k ** -exponent) >= p * total) ?? done;
          expect(remainderQuantile(d, done, p), `${exponent} ${done} ${p}`).toBe(rank - done);
        }
      }
    }
  });

  it("agrees with the samples of each family that are above the done part", async () => {
    const positive = fc.double({ min: 0.3, max: 4, noNaN: true });
    const simple: fc.Arbitrary<DistributionSpec> = fc.oneof(
      fc.record({ family: fc.constant("lognormal" as const), mu: fc.double({ min: -2, max: 2, noNaN: true }), sigma: positive }),
      fc.record({ family: fc.constant("pareto" as const), scale: positive, shape: positive }),
      fc.record({ family: fc.constant("beta" as const), a: positive, b: positive }),
      fc.record({ family: fc.constant("zipf" as const), n: fc.integer({ min: 1, max: 60 }), exponent: positive }),
      fc.record({ family: fc.constant("recorded" as const), values: fc.array(fc.integer({ min: 0, max: 30 }), { minLength: 1, maxLength: 12 }) }),
    );
    const spec: fc.Arbitrary<DistributionSpec> = fc.oneof(simple, fc.record({ family: fc.constant("mixture" as const), parts: fc.array(fc.record({ weight: positive, part: simple }), { minLength: 1, maxLength: 3 }) }));
    await fc.assert(
      fc.property(spec, fc.double({ min: 0, max: 0.8, noNaN: true }), fc.double({ min: 0.05, max: 0.95, noNaN: true }), fc.integer(), (law, q, p, seed) => {
        const d = distributionOf(law, random(seed));
        const done = d.quantile(q);
        const next = sampler(law, random(seed));
        const rests = Array.from({ length: 4000 }, next).filter((x) => x > done).map((x) => x - done);
        const rest = remainderQuantile(d, done, p);
        if (rests.length === 0) return d.cdf(done) > 0.99;
        // A share of the samples is within 5 standard errors of its probability. A relative step of 1e-9 covers the last digits.
        const noise = 5 * Math.sqrt(0.25 / rests.length);
        const step = 1e-9 * (done + rest);
        const upTo = rests.filter((x) => x <= rest + step).length / rests.length;
        const before = rests.filter((x) => x < rest - step).length / rests.length;
        return upTo >= p - noise && before <= p + noise;
      }),
      { seed: seedOf("remainderQuantile samples"), numRuns: 200 },
    );
  });

  it("keeps the probability of the rest: cdf(done + rest) is the share p of the probability above done", async () => {
    await fc.assert(
      fc.property(fc.constantFrom(...CONTINUOUS), fc.double({ min: 0, max: 0.95, noNaN: true }), fc.double({ min: 0, max: 0.999, noNaN: true }), (spec, q, p) => {
        const d = distributionOf(spec, random(1));
        const done = d.quantile(q);
        const below = d.cdf(done);
        const rest = remainderQuantile(d, done, p);
        if (!(rest >= 0)) return false;
        return Math.abs(d.cdf(done + rest) - (below + p * (1 - below))) < 1e-9 || rest === 0;
      }),
      { seed: seedOf("remainderQuantile probability"), numRuns: 300 },
    );
  });

  it("grows with p and does not go below 0", async () => {
    await fc.assert(
      fc.property(fc.constantFrom(...CONTINUOUS), fc.double({ min: -1, max: 20, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (spec, done, a, b) => {
        const d = distributionOf(spec, random(1));
        const low = remainderQuantile(d, done, Math.min(a, b));
        const high = remainderQuantile(d, done, Math.max(a, b));
        return low >= 0 && low <= high;
      }),
      { seed: seedOf("remainderQuantile order"), numRuns: 300 },
    );
  });

  it("takes a law with only cdf and quantile, and gives the same rest away from the tail", () => {
    const law = distributionOf({ family: "pareto", scale: 1, shape: 3 }, random(1));
    const plain: Distribution = { family: law.family, discrete: law.discrete, cdf: law.cdf, quantile: law.quantile };
    for (const done of [0, 1, 2.5, 6]) for (const p of [0, 0.1, 0.5, 0.75]) expect(remainderQuantile(plain, done, p)).toBe(remainderQuantile(law, done, p));
    expect(remainderQuantile(plain, 1e9, 0.5)).toBe(0);
    // The cdf of this mixture ends one step below 1, because ten times 0.1 rounds. The probability does not go above 1.
    const part = { family: "recorded", values: [1, 2, 3] } as const;
    const mixture = distributionOf({ family: "mixture", parts: Array.from({ length: 10 }, () => ({ weight: 1, part })) }, random(1));
    const ends: Distribution = { family: mixture.family, discrete: mixture.discrete, cdf: mixture.cdf, quantile: mixture.quantile };
    expect(mixture.cdf(3)).toBeLessThan(1);
    expect(remainderQuantile(ends, 3, 0)).toBe(0);
    expect(remainderQuantile(mixture, 3, 0)).toBe(0);
  });

  it("refuses a done part that is not finite, and p outside 0 to 1", () => {
    const d = distributionOf({ family: "lognormal", mu: 0, sigma: 1 }, random(1));
    expect(() => remainderQuantile(d, Number.NaN, 0.5)).toThrow(RangeError);
    expect(() => remainderQuantile(d, Number.POSITIVE_INFINITY, 0.5)).toThrow(RangeError);
    expect(() => remainderQuantile(d, 1, 1.5)).toThrow(RangeError);
    expect(() => remainderQuantile(d, 1, Number.NaN)).toThrow(RangeError);
  });
});

describe("the quantile of a probability that cdf gives", () => {
  const r = random(1);

  it("is the value itself, for each value of a recorded table and each rank of a zipf law", () => {
    const wrong: string[] = [];
    for (const n of [1, 2, 3, 10, 49, 100, 365, 1000]) {
      const table = distributionOf({ family: "recorded", values: Array.from({ length: n }, (_, i) => i + 1) }, r);
      const zipf = distributionOf({ family: "zipf", n, exponent: 1 }, r);
      for (let x = 1; x <= n; x++) for (const d of [table, zipf]) if (d.quantile(d.cdf(x)) !== x) wrong.push(`${d.family} ${n}: ${x} gives ${d.quantile(d.cdf(x))}`);
    }
    expect(wrong).toEqual([]);
    const bytes = distributionOf(recordedSpec(GIT_BLOB_BYTES), r);
    expect([bytes.cdf(413), bytes.quantile(0.07)]).toEqual([0.07, 413]);
  });

  it("is the smallest value whose cdf is the probability or more, for each probability", async () => {
    const values = fc.array(fc.integer({ min: -50, max: 50 }), { minLength: 1, maxLength: 120 });
    const laws = fc.oneof(
      values.map((list): DistributionSpec => ({ family: "recorded", values: list })),
      fc.record({ family: fc.constant("zipf" as const), n: fc.integer({ min: 1, max: 120 }), exponent: fc.double({ min: 0, max: 3, noNaN: true }) }),
    );
    // A whole part of the count, and the doubles next to it, are the probabilities where a product rounds.
    const probabilities = fc.oneof(fc.double({ min: 0, max: 1, noNaN: true }), fc.tuple(fc.integer({ min: 1, max: 120 }), fc.integer({ min: 0, max: 120 })).map(([n, k]) => Math.min(k, n) / n));
    await fc.assert(
      fc.property(laws, probabilities, (spec, u) => {
        const d = distributionOf(spec, random(1));
        const support = spec.family === "recorded" ? [...new Set(spec.values)].sort((a, b) => a - b) : Array.from({ length: (spec as { n: number }).n }, (_, i) => i + 1);
        expect(d.quantile(u)).toBe(support.find((x) => d.cdf(x) >= u));
      }),
      { seed: seedOf("quantile of a cdf"), numRuns: 500 },
    );
  });
});
