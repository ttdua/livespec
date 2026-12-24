import { describe, expect, test } from "bun:test";
import type { SessionConfinement } from "@livespec/contracts";
import { sandboxCommand } from "../../src/sandbox/command.ts";

const AGENT = { command: "pi-acp", args: ["--runtime", "pi"] };
const SCRATCH = "/u/x/projects/.livespec/i/s";
const CONFINEMENT: SessionConfinement = {
  lockedPaths: ["/u/x/projects", "/u/x/projects/data"],
  scratch: SCRATCH,
  tmp: `${SCRATCH}/tmp`,
};

/** The profile text and the `-D` definitions of a macOS command, with names replaced by paths. */
function seatbelt(c: SessionConfinement) {
  const { command, args } = sandboxCommand("darwin", AGENT, c, "unused");
  const defines = new Map<string, string>();
  let i = 0;
  for (; args[i] === "-D"; i += 2) {
    const [name = "", ...path] = (args[i + 1] ?? "").split("=");
    defines.set(name, path.join("="));
  }
  expect(args[i]).toBe("-p");
  const profile = args[i + 1] ?? "";
  const resolved = profile.replace(/\(param "(\w+)"\)/g, (_, name: string) => {
    const path = defines.get(name);
    expect(path).toBeDefined();
    return `"${path}"`;
  });
  return { command, profile, resolved, rest: args.slice(i + 2) };
}

/** The flags between `bwrap` and `--`, and what follows it. */
function bwrapArgs(c: SessionConfinement) {
  const { command, args } = sandboxCommand("linux", AGENT, c, "/usr/bin/bwrap");
  expect(command).toBe("/usr/bin/bwrap");
  const end = args.indexOf("--");
  return { flags: args.slice(0, end).join(" "), rest: args.slice(end + 1) };
}

describe("sandboxCommand on macOS", () => {
  test("runs sandbox-exec and keeps the agent's command and arguments", () => {
    const { command, rest } = seatbelt(CONFINEMENT);
    expect(command).toBe("/usr/bin/sandbox-exec");
    expect(rest).toEqual(["pi-acp", "--runtime", "pi"]);
  });

  test("passes every path as a definition, never as profile text", () => {
    const { profile } = seatbelt(CONFINEMENT);
    expect(profile.match(/"\/[^"]*"/g)).toEqual(['"/bin/ps"']);
  });

  test("orders the rules so that the last match gives the lock", () => {
    const { resolved } = seatbelt(CONFINEMENT);
    expect(resolved.split("\n")).toEqual([
      "(version 1)",
      "(allow default)",
      '(deny file-write* (subpath "/u/x/projects") (subpath "/u/x/projects/data"))',
      `(allow file-write* (subpath "${SCRATCH}"))`,
      `(deny file-write-unlink (literal "${SCRATCH}") (literal "/u") (literal "/u/x"))`,
      '(allow process-exec (with no-sandbox) (literal "/bin/ps"))',
    ]);
  });
});

describe("sandboxCommand on Linux", () => {
  test("binds nothing writable again under a locked root", () => {
    const { flags } = bwrapArgs({ ...CONFINEMENT, lockedPaths: ["/", "/a/b"] });
    expect(flags).not.toContain("--bind /a /a");
  });

  test("binds ancestors, locks the paths and frees the scratch folder", () => {
    const { flags, rest } = bwrapArgs(CONFINEMENT);
    expect(flags).toBe(
      [
        "--unshare-user",
        "--unshare-pid",
        "--dev-bind / /",
        "--proc /proc",
        "--bind /u /u",
        "--bind /u/x /u/x",
        "--ro-bind /u/x/projects /u/x/projects",
        "--ro-bind /u/x/projects/data /u/x/projects/data",
        `--bind ${SCRATCH} ${SCRATCH}`,
        "--cap-drop ALL",
        "--die-with-parent",
      ].join(" "),
    );
    expect(rest).toEqual(["pi-acp", "--runtime", "pi"]);
  });

  test("orders locked paths shallow to deep and never binds a locked ancestor again", () => {
    const { flags } = bwrapArgs({
      ...CONFINEMENT,
      lockedPaths: ["/a/b/c/d", "/top", "/a/b"],
    });
    expect(flags).toBe(
      [
        "--unshare-user",
        "--unshare-pid",
        "--dev-bind / /",
        "--proc /proc",
        "--bind /a /a",
        "--ro-bind /top /top",
        "--ro-bind /a/b /a/b",
        "--ro-bind /a/b/c/d /a/b/c/d",
        `--bind ${SCRATCH} ${SCRATCH}`,
        "--cap-drop ALL",
        "--die-with-parent",
      ].join(" "),
    );
  });
});
