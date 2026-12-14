import { Glob } from "bun";
import { expect, test } from "bun:test";
import { ROOT } from "./helpers";

const CALL = "Bun.serve(";
/** Prose that names `Bun.serve(` without calling it. */
const PROSE = new Set(["scripts/design/briefs.ts"]);

/** The text of each `Bun.serve(...)` argument list in `source`, matched by balanced parentheses. */
function serveArguments(source: string): string[] {
  const found: string[] = [];
  for (let start = source.indexOf(CALL); start !== -1; start = source.indexOf(CALL, start + 1)) {
    let depth = 0;
    let end = start + CALL.length - 1;
    for (; end < source.length; end++) {
      if (source[end] === "(") depth++;
      else if (source[end] === ")" && --depth === 0) break;
    }
    found.push(source.slice(start + CALL.length, end).trim());
  }
  return found;
}

// A server on all interfaces can get a port another process already holds on 127.0.0.1 only,
// so a client calling 127.0.0.1 reaches that process instead (#163).
test("every Bun.serve object literal binds an explicit loopback hostname", async () => {
  const offenders: string[] = [];
  for await (const file of new Glob("{apps,packages,scripts,tests}/**/*.ts").scan({ cwd: ROOT })) {
    if (file.includes("node_modules/") || PROSE.has(file)) continue;
    const source = await Bun.file(`${ROOT}/${file}`).text();
    for (const args of serveArguments(source)) {
      if (args.startsWith("{") && !args.includes('hostname: "127.0.0.1"')) offenders.push(file);
    }
  }
  expect(offenders).toEqual([]);
});
