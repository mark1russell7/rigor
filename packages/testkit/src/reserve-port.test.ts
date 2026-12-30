import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { type AddressInfo, type Server, createServer } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { type ReservedPort, childServerGroup, reservePort } from "./child.ts";
import { lastPort } from "./reserve-port.ts";

const children = childServerGroup();
const reserved: ReservedPort[] = [];
const servers: Server[] = [];
afterEach(async () => {
  await children.stopAll();
  await Promise.all(reserved.splice(0).map((each) => each.release()));
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
});

/** This function reserves a port that the end of the test releases. */
const reserve = async (options?: Parameters<typeof reservePort>[0]): Promise<ReservedPort> => {
  const port = await reservePort(options);
  reserved.push(port);
  return port;
};

/** This function gives a server on a port. A port with a user gives an error. */
const serverOn = (port: number): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      servers.push(server);
      resolve((server.address() as AddressInfo).port);
    });
  });

describe("reservePort", () => {
  it("gives a port to a program that needs it before its start", async () => {
    const { port } = await reserve();
    const script = `const port = Number(process.env.APP_PORT); if (port === 0) process.exit(1);
      require("node:http").createServer((q, s) => s.end("ok")).listen(port, "127.0.0.1", () => console.log(port));`;
    const server = await children.start({ command: process.execPath, args: ["-e", script], env: { ...process.env, APP_PORT: String(port) } });
    expect(server.port).toBe(port);
    expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toBe("ok");
  });

  it("gives a port that the system does not give by itself", async () => {
    const { port } = await reserve();
    const range = "/proc/sys/net/ipv4/ip_local_port_range";
    const first = existsSync(range) ? Number(readFileSync(range, "utf8").trim().split(/\s+/)[0]) : 49_152;
    expect(port).toBeLessThan(first);
    expect(port).toBeGreaterThan(10_240);
  });

  it("gives no port two times, also to calls at the same time", async () => {
    // The range has 200 pairs for 60 calls, so many calls try the same pair
    const { port: base } = await reserve();
    const range = { from: base - 401, to: base - 2 };
    const ports = (await Promise.all(Array.from({ length: 60 }, () => reserve(range)))).map((each) => each.port);
    expect(new Set(ports).size).toBe(60);
  });

  it("goes past a pair with a guard, and past a port with a user of another kind", async () => {
    // The test holds its own pair, and it gives the port of that pair back to a plain server
    const { port, release } = await reserve();
    const pair = { from: port - 1, to: port };
    await expect(reservePort(pair)).rejects.toThrow(`each pair of ports from ${port - 1} to ${port} has a user`);
    await serverOn(port);
    await release();
    await expect(reservePort(pair)).rejects.toThrow("has a user");
  });

  it("sees the guard of another process", async () => {
    const { port } = await reserve();
    const module = JSON.stringify(new URL("./reserve-port.ts", import.meta.url).href);
    const script = `import(${module}).then((m) => m.reservePort({ from: ${port - 1}, to: ${port} })).then((r) => console.log("port", r.port), (e) => console.log(e.message));`;
    expect(execFileSync(process.execPath, ["-e", script], { encoding: "utf8" })).toContain("has a user");
  });

  it("gives the pair again after the release, and a second release does nothing", async () => {
    const { port, release } = await reserve();
    await release();
    await release();
    const again = await reserve({ from: port - 1, to: port });
    expect(again.port).toBe(port);
  });

  it.each([
    { from: 20_001, to: 20_002 },
    { from: 0, to: 100 },
    { from: 65_000, to: 70_000 },
    { from: 20_000.5, to: 20_010 },
  ])("throws for a range with no pair: $from to $to", async (range) => {
    await expect(reservePort(range)).rejects.toThrow(RangeError);
  });
});

describe("lastPort", () => {
  it.each([
    ["32768\t60999\n", 32_767],
    ["20000\t60999\n", 19_999],
    // The system gives all the ports of the default range by itself
    ["1024\t65535\n", 32_767],
    ["10241 65535\n", 32_767],
    ["no numbers", 32_767],
    ["", 32_767],
  ])("gives the end of the range for %j", (text, last) => {
    expect(lastPort(text, 10_240)).toBe(last);
  });
});
