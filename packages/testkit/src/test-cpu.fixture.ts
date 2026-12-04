import { expect, it } from "vitest";

// This file is the fixture of `test-cpu.test.ts`. That test starts vitest on this file only.

/** This function uses the CPU of its thread for `ms` milliseconds, with no wait, and gives a sum. */
function spin(ms: number): number {
  const start = process.threadCpuUsage();
  let sum = 0;
  for (;;) {
    for (let i = 0; i < 20_000; i++) sum += Math.sqrt(i);
    const used = process.threadCpuUsage(start);
    if ((used.user + used.system) / 1000 >= ms) return sum;
  }
}

it("uses the CPU", () => {
  expect(spin(120)).toBeGreaterThan(0);
}, 1000);

it("waits on a timer", async () => {
  await new Promise((resolve) => setTimeout(resolve, 120));
});

it.concurrent("runs concurrently", () => {
  expect(spin(1)).toBeGreaterThan(0);
});
