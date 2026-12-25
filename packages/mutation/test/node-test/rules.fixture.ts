// The fixture of node-test.test.ts. The same file runs with `node --test` and with Vitest through the stand-in of `node:test`.
// Some of its tests fail on purpose. The test compares the outcome of each name on the two runners.
import assert from "node:assert/strict";
import nodeTest, { after, afterEach, before, beforeEach, describe, it, mock, suite, test } from "node:test";

const log: string[] = [];
const target = { read: (): number => 1 };

before(() => {
  log.push("before");
});
beforeEach(() => {
  log.push("each");
  // Vitest calls a function that a hook gives. node:test does not.
  return () => log.push("a teardown");
});
afterEach(() => undefined);
after(() => undefined);

test("a pass", () => assert.equal(log.join(), "before,each"));
test("a value of a hook is not a teardown", () => assert.equal(log.includes("a teardown"), false));
test("a fail", () => assert.equal(1, 2));
test("a rejection", async () => Promise.reject(new Error("no")));
test("a skip by option", { skip: "a reason" }, () => assert.fail());
test("a skip that is false", { skip: false }, () => undefined);
test.skip("a skip by form", () => assert.fail());
test("a skip in the test, and the function goes on", (t) => {
  t.skip("a reason");
  log.push("after the skip");
});
test("the function went on after the skip", () => assert.ok(log.includes("after the skip")));
test("a fail after a skip", (t) => {
  t.skip();
  assert.fail();
});
test("no function");
test(function namedByItsFunction() {});
test("a callback that ends", (_t, done) => void setImmediate(done));
test("a callback with an error", (_t, done) => void setImmediate(() => done(new Error("no"))));
test("a time limit", { timeout: 50 }, () => new Promise((resolve) => setTimeout(resolve, 5000).unref()));

test("subtests in order, with the hooks and the last work", async (t) => {
  const steps: string[] = [];
  t.after(() => assert.deepEqual(steps, ["hook", "a", "hook", "b"]));
  t.beforeEach(() => void steps.push("hook"));
  void t.test("a", async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    steps.push("a");
  });
  await t.test("b", () => void steps.push("b"));
});
const ran: string[] = [];
test("a subtest that fails, and the next one runs", async (t) => {
  await t.test("bad", () => assert.fail());
  await t.test("next", () => void ran.push("next"));
});
test("the next subtest ran", () => assert.deepEqual(ran, ["next"]));
test("a subtest with a skip", async (t) => {
  await t.test("left out", { skip: true }, () => assert.fail());
});
test("a last work that fails", (t) => t.after(() => assert.fail()));

test("a mock of the test", (t) => {
  t.mock.method(target, "read", () => 2);
  assert.equal(target.read(), 2);
});
test("the mock is gone after its test", () => assert.equal(target.read(), 1));
test("a mock of the file", () => {
  const read = mock.fn(() => 3);
  read();
  assert.equal(read.mock.callCount(), 1);
});

describe("a suite", () => {
  it("a pass in it", () => undefined);
  it("a fail in it", () => assert.fail());
  suite("a suite below", () => void nodeTest("the default export", () => undefined));
});
describe.skip("a suite that is left out", () => void it("never", () => assert.fail()));
