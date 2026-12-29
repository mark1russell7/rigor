import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { asyncStep, runModelAsync, step, type AsyncStep } from "./model.ts";

/** This function waits for the next turn of the event loop. */
const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** A stack that waits before each change. With `faultAt`, a push at that size loses its value. */
class SlowStack {
  readonly items: number[] = [];
  private readonly faultAt: number | undefined;
  constructor(faultAt?: number) {
    this.faultAt = faultAt;
  }
  async push(value: number): Promise<void> {
    await tick();
    if (this.items.length === this.faultAt) return;
    this.items.push(value);
  }
  async pop(): Promise<number | undefined> {
    await tick();
    return this.items.pop();
  }
}

const slowSteps: fc.Arbitrary<AsyncStep<SlowStack, number[]>> = fc.oneof(
  fc.integer({ min: 0, max: 9 }).map((value) => asyncStep(`push(${value})`, async (sut: SlowStack, model: number[]) => {
    await sut.push(value);
    model.push(value);
  })),
  fc.constant(asyncStep("pop", async (sut: SlowStack, model: number[]) => {
    expect(await sut.pop()).toBe(model.pop());
  })),
);

const sameItems = (sut: SlowStack, model: number[]): void => {
  expect(sut.items).toEqual(model);
};

/**
 * This function waits for `body` and gives the message of the error that it rejects with. `fast-check` puts the error of
 * the property in `cause`, so the message has the cause too.
 */
const failure = async (body: () => Promise<void>): Promise<string> => {
  try {
    await body();
  } catch (error) {
    return `${String(error)}\n${String((error as Error).cause)}`;
  }
  throw new Error("The property did not fail");
};

describe("runModelAsync", () => {
  it("passes when the implementation agrees with the model", async () => {
    await runModelAsync({ create: () => ({ sut: new SlowStack(), model: [] }), steps: slowSteps, check: sameItems, numRuns: 30 });
  });

  it("shrinks a failure to the shortest sequence, with the labels of its steps", async () => {
    const message = await failure(() =>
      runModelAsync({
        create: () => ({ sut: new SlowStack(3), model: [] }),
        steps: slowSteps,
        check: sameItems,
        numRuns: 100,
        parameters: { seed: 7 },
      }),
    );
    // The fault needs 4 pushes: three to reach the size 3, and one that it loses. The shrink also makes each value 0.
    expect(message).toContain("[push(0),push(0),push(0),push(0)]");
  });

  it("waits for each step before its check, and for each check before the next step", async () => {
    const order: string[] = [];
    await runModelAsync({
      create: async () => {
        await tick();
        return { sut: order, model: null };
      },
      steps: fc.constant(asyncStep("wait", async (sut: string[]) => {
        sut.push("step start");
        // The step waits longer than the check, so a runner that does not wait for the step gives a check before "step end".
        await tick();
        await tick();
        sut.push("step end");
      })),
      check: async (sut) => {
        await tick();
        sut.push("check");
      },
      clear: () => {
        order.length = 0;
      },
      maxSteps: 3,
      numRuns: 10,
      parameters: { seed: 1 },
    });
    // The order of the last run: a check, then each step and its check, with no overlap.
    const steps = order.filter((entry) => entry === "step start").length;
    expect(order).toEqual(["check", ...Array.from({ length: steps }, () => ["step start", "step end", "check"]).flat()]);
  });

  it("fails when a check rejects", async () => {
    const message = await failure(() =>
      runModelAsync({
        create: () => ({ sut: null, model: null }),
        steps: fc.constant(asyncStep("none", () => {})),
        check: async () => {
          await tick();
          throw new Error("the check rejected");
        },
        numRuns: 5,
      }),
    );
    expect(message).toContain("the check rejected");
  });

  it("disposes each implementation once and waits for it, also in the runs of a shrink and when a check throws", async () => {
    let created = 0;
    const disposed = new Set<SlowStack>();
    let open = 0;
    await failure(() =>
      runModelAsync({
        create: () => {
          // The dispose of the run before has ended
          expect(open).toBe(0);
          created += 1;
          open += 1;
          return { sut: new SlowStack(2), model: [] };
        },
        steps: slowSteps,
        check: sameItems,
        dispose: async (sut) => {
          expect(disposed.has(sut)).toBe(false);
          await tick();
          disposed.add(sut);
          open -= 1;
        },
        numRuns: 100,
        parameters: { seed: 3 },
      }),
    );
    expect(created).toBeGreaterThan(1);
    expect(disposed.size).toBe(created);
  });

  it("takes the steps of step next to the steps of asyncStep", async () => {
    let runs = 0;
    await runModelAsync({
      create: () => {
        runs += 1;
        return { sut: new SlowStack(), model: [] as number[] };
      },
      steps: fc.oneof(
        slowSteps,
        fc.constant(step("size", (sut: SlowStack, model: number[]) => expect(sut.items.length).toBe(model.length))),
      ),
      check: sameItems,
      numRuns: 100,
      parameters: { numRuns: 7 },
    });
    expect(runs).toBe(7);
  });
});
