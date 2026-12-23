#!/usr/bin/env node
// The bin `rigor-peer`: the control server of http-peer.ts as a program, for example as the command of a container.
import { parseArgs } from "node:util";
import { startPeerControl } from "./http-peer.ts";

try {
  const { values } = parseArgs({ options: { host: { type: "string", default: "127.0.0.1" }, port: { type: "string", default: "0" } } });
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new RangeError(`--port is a whole number from 0 to 65535, not ${values.port}.`);
  const control = await startPeerControl({ listen: { host: values.host, port } });
  // Node.js as the first process of a container has no default handler of these signals
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => void control.close());
  process.stdout.write(`${JSON.stringify({ control: control.url, port: control.port })}\n`);
} catch (error) {
  process.stderr.write(`rigor-peer: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
