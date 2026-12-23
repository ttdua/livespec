import { dirname, sep } from "node:path";
import type { SessionConfinement } from "@livespec/contracts";
import { isWithin } from "./confinement.ts";

export type AgentCommand = { readonly command: string; readonly args: readonly string[] };

const SANDBOX_EXEC = "/usr/bin/sandbox-exec";

/**
 * The agent's command inside the platform's sandbox. Pure. Every path is a separate argument, so
 * no path is ever read as profile text.
 */
export function sandboxCommand(
  platform: "darwin" | "linux",
  a: AgentCommand,
  c: SessionConfinement,
  bwrap: string,
): AgentCommand {
  const locked = shallowFirst(c.lockedPaths);
  const ancestors = unlockedAncestors(locked);
  return platform === "darwin"
    ? seatbeltCommand(a, locked, ancestors, c.scratch)
    : bwrapCommand(a, locked, ancestors, c.scratch, bwrap);
}

const depth = (path: string) => path.split(sep).length;
const shallowFirst = (paths: readonly string[]) => paths.toSorted((x, y) => depth(x) - depth(y));

/**
 * The folders above the locked paths, without `/` and without those a lock already covers. They
 * stay writable but must not be renamed, or the locked path would move away from its lock.
 */
function unlockedAncestors(locked: readonly string[]): string[] {
  const found = new Set<string>();
  for (const path of locked) {
    for (let dir = dirname(path); dir !== dirname(dir); dir = dirname(dir)) {
      if (!locked.some((l) => isWithin(dir, l))) found.add(dir);
    }
  }
  return shallowFirst([...found]);
}

/** macOS Seatbelt: the last matching rule wins, so the order of the rules is the lock. */
function seatbeltCommand(
  a: AgentCommand,
  locked: readonly string[],
  ancestors: readonly string[],
  scratch: string,
): AgentCommand {
  const defines: string[] = [];
  const filter = (kind: "literal" | "subpath", name: string, path: string) => {
    defines.push("-D", `${name}=${path}`);
    return `(${kind} (param "${name}"))`;
  };
  const locks = locked.map((path, i) => filter("subpath", `LOCKED_${i}`, path));
  const scratchTree = filter("subpath", "SCRATCH", scratch);
  const pinned = [
    `(literal (param "SCRATCH"))`,
    ...ancestors.map((path, i) => filter("literal", `ANCESTOR_${i}`, path)),
  ];
  const profile = [
    "(version 1)",
    "(allow default)",
    `(deny file-write* ${locks.join(" ")})`,
    `(allow file-write* ${scratchTree})`,
    `(deny file-write-unlink ${pinned.join(" ")})`,
    // `ps` is set-uid and cannot write files; build tools call it.
    '(allow process-exec (with no-sandbox) (literal "/bin/ps"))',
  ].join("\n");
  return { command: SANDBOX_EXEC, args: [...defines, "-p", profile, a.command, ...a.args] };
}

/** Linux `bwrap`: later mounts cover earlier ones. A mount point cannot be renamed. */
function bwrapCommand(
  a: AgentCommand,
  locked: readonly string[],
  ancestors: readonly string[],
  scratch: string,
  bwrap: string,
): AgentCommand {
  const bind = (flag: "--bind" | "--ro-bind") => (path: string) => [flag, path, path];
  const args = [
    // A set-uid `bwrap` would otherwise share the user namespace and leave `/proc/<pid>/root` writable.
    "--unshare-user",
    // A child that leaves the process group outlives the group kill, but not its process namespace.
    "--unshare-pid",
    "--dev-bind",
    "/",
    "/",
    "--proc",
    "/proc",
    ...ancestors.flatMap(bind("--bind")),
    ...locked.flatMap(bind("--ro-bind")),
    ...bind("--bind")(scratch),
    "--cap-drop",
    "ALL",
    "--die-with-parent",
    "--",
    a.command,
    ...a.args,
  ];
  return { command: bwrap, args };
}
