/**
 * The lanes of the memory bandwidth probe for Node: each lane is a thread of `node:worker_threads` that runs `LANE_SOURCE`.
 * The entry also gives the core of `./bandwidth`, so a Node caller needs one import.
 */
import { Worker } from "node:worker_threads";
import { LANE_SOURCE, type LaneFactory, laneOver, messageQueue } from "./bandwidth.ts";

export * from "./bandwidth.ts";

/**
 * The lanes of Node. Each lane is a thread with its own two buffers.
 * The kernel `source` is `LANE_SOURCE` by default. The compute probe gives `COMPUTE_LANE_SOURCE` of `./compute`.
 */
export function nodeLanes(source: string = LANE_SOURCE): LaneFactory {
  const code = `const { parentPort } = require("node:worker_threads"); const post = (m) => parentPort.postMessage(m); const listen = (f) => parentPort.on("message", f);\n${source}`;
  return async (bytes, passes) => {
    const worker = new Worker(code, { eval: true });
    const queue = messageQueue();
    worker.on("message", queue.push);
    worker.on("error", queue.fail);
    worker.on("exit", (code) => queue.fail(new Error(`bandwidth: the worker stopped with the code ${code}`)));
    return laneOver(
      {
        send: (message) => worker.postMessage(message),
        next: queue.next,
        close: async () => {
          await worker.terminate();
        },
      },
      bytes,
      passes,
    );
  };
}
