/**
 * This internal file compares two reads of `stamp-os.ts`. It imports no package, so the job of the compare installs nothing.
 * The compare has no fixed value, so a new version of the bundler does not fail it.
 */

/** One stamp of a read. */
export interface StampOsRow {
  readonly hash: string;
  readonly parts: Readonly<Record<string, string>>;
  readonly inputs: readonly string[];
}

/** The read of one operating system. */
export interface StampOsRead {
  readonly platform: string;
  readonly rows: Readonly<Record<string, StampOsRow>>;
}

/** Each flip row changes one thing of the row `tree`, and this table names the part that the change moves. */
const FLIPS: readonly (readonly [string, string])[] = [
  ["flip-code", "code"],
  ["flip-data", "data"],
  ["flip-engine", "engines"],
];

function rowFindings(name: string, a: StampOsRow, b: StampOsRow): string[] {
  const found: string[] = [];
  if (a.hash !== b.hash) found.push(`${name}: the hash differs`);
  for (const part of new Set([...Object.keys(a.parts), ...Object.keys(b.parts)])) {
    if (a.parts[part] !== b.parts[part]) found.push(`${name}: the part ${part} differs`);
  }
  if (a.inputs.join("\n") !== b.inputs.join("\n")) found.push(`${name}: the inputs differ`);
  for (const input of [...a.inputs, ...b.inputs]) {
    if (input.includes("\\")) found.push(`${name}: the input ${input} has a backslash`);
  }
  return found;
}

/**
 * This function gives the faults of two reads. It gives none when two different operating systems agree on each row, and each flip moved its own part on both.
 * Two reads of one operating system are a fault, because they do not read a difference of operating systems.
 */
export function stampOsFindings(a: StampOsRead, b: StampOsRead): readonly string[] {
  const found: string[] = [];
  if (a.platform === b.platform) found.push(`both reads come from ${a.platform}`);
  for (const name of new Set([...Object.keys(a.rows), ...Object.keys(b.rows)])) {
    const left = a.rows[name];
    const right = b.rows[name];
    if (left === undefined || right === undefined) found.push(`${name}: one read has no such row`);
    else found.push(...rowFindings(name, left, right));
  }
  for (const read of [a, b]) {
    const plain = read.rows["tree"];
    if (plain === undefined) continue;
    for (const [name, part] of FLIPS) {
      const flipped = read.rows[name];
      if (flipped === undefined) continue;
      if (flipped.hash === plain.hash) found.push(`${name} on ${read.platform}: the hash did not move`);
      if (flipped.parts[part] === plain.parts[part]) found.push(`${name} on ${read.platform}: the part ${part} did not move`);
    }
  }
  return found;
}

/** This function gives a copy of a read with one injected fault: another `code` part in the row `tree`. The compare in CI must read it as a fault. */
export function withInjectedFault(read: StampOsRead): StampOsRead {
  const plain = read.rows["tree"];
  if (plain === undefined) throw new Error("The read has no row tree.");
  return { ...read, rows: { ...read.rows, tree: { ...plain, parts: { ...plain.parts, code: "injected" } } } };
}
