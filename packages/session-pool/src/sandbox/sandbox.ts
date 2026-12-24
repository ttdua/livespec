import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { SessionConfinement } from "@livespec/contracts";
import type { SandboxAccess } from "../domain/sandbox-access.ts";
import {
  bunSandboxRunner,
  checkSandbox,
  NOT_STARTED,
  type AgentCommand,
  type SandboxCheck,
  type SandboxRunner,
} from "./check.ts";
import { reachesLockedPath, temporaryFolderObjection } from "./confinement.ts";
import { existingOwnFiles, existingPaths, readablePaths } from "./existing-paths.ts";
import { listGitConfigFiles, hostPaths } from "./host-paths.ts";
import { profileFiles } from "./profile-files.ts";
import { KEYCHAIN_FOLDER, nonoProfile } from "./profile.ts";

export type { AgentCommand, SandboxCheck, SandboxRunner } from "./check.ts";

/** A command that runs confined; `release` drops what was made for it and never rejects. */
export type WrappedCommand = AgentCommand & { release(): Promise<void> };

export type AgentSandbox = {
  /** Whether the sandbox works on this host. A pass and its program are kept; never rejects. */
  check(): Promise<SandboxCheck>;
  /** Why this confinement cannot be locked on this host; `undefined` when it can. */
  objection(c: SessionConfinement): string | undefined;
  /**
   * The command inside the sandbox, run by the program that passed `check`, or by the one found
   * now before any pass. `path` is the `PATH` the command gets. Rejects when this host has no
   * sandbox program or `access` would open a locked path.
   */
  wrap(
    a: AgentCommand & { readonly path: string },
    c: SessionConfinement,
    access: SandboxAccess,
  ): Promise<WrappedCommand>;
};

type Platform = "darwin" | "linux";
type Program = { platform: Platform; nono: string } | { missing: string };

/** The parts of `access` that exist on this host; the written ones as real paths only. */
async function presentAccess(access: SandboxAccess, home: string): Promise<SandboxAccess> {
  const [write, writeFiles, read, [keychain]] = await Promise.all([
    existingPaths(access.write, home),
    existingOwnFiles(access.writeFiles, home),
    readablePaths(access.read, home),
    existingPaths([`~/${KEYCHAIN_FOLDER}`], home),
  ]);
  const hasKeychain = keychain === join(home, KEYCHAIN_FOLDER);
  return { write, writeFiles, read, keychain: access.keychain && hasKeychain };
}

function requireLocked(access: SandboxAccess, home: string, c: SessionConfinement): void {
  const opened = [...access.write, ...access.writeFiles, ...access.read];
  if (access.keychain) opened.push(join(home, KEYCHAIN_FOLDER));
  if (opened.some((path) => reachesLockedPath(path, c.lockedPaths))) {
    throw new Error("the agent's own folders would open a locked path");
  }
}

/** The sandbox of this host: `nono` on macOS and Linux. */
export function createAgentSandbox(o: {
  dataDir: string;
  home?: string;
  platform?: NodeJS.Platform;
  which?: (name: string) => string | null;
  run?: SandboxRunner;
  gitConfigFiles?: () => Promise<readonly string[]>;
}): AgentSandbox {
  const platform = o.platform ?? process.platform;
  const which = o.which ?? ((name: string) => Bun.which(name));
  const run = o.run ?? bunSandboxRunner;
  const gitConfigFiles = o.gitConfigFiles ?? (() => listGitConfigFiles());
  const files = profileFiles(o.dataDir);
  let verdict: Promise<SandboxCheck> | undefined;
  let proven: Program | undefined;

  /** The sandbox program of this host, looked up anew on each call. */
  function program(): Program {
    if (platform !== "darwin" && platform !== "linux") {
      return { missing: `sandboxes are not supported on ${platform}` };
    }
    const nono = which("nono");
    return nono === null ? { missing: "nono is not installed" } : { platform, nono };
  }

  async function wrapWith(
    found: Program,
    a: AgentCommand & { readonly path: string },
    c: SessionConfinement,
    access: SandboxAccess,
  ): Promise<WrappedCommand> {
    if ("missing" in found) throw new Error(found.missing);
    const home = await realpath(o.home ?? homedir());
    const present = await presentAccess(access, home);
    requireLocked(present, home, c);
    const host = await hostPaths({ home, path: a.path, command: a.command, gitConfigFiles });
    const profile = nonoProfile({
      platform: found.platform,
      home,
      confinement: c,
      access: present,
      host,
    });
    const file = await files.write(profile);
    return {
      command: found.nono,
      args: ["--silent", "wrap", "--profile", file, "--", a.command, ...a.args],
      release: () => files.remove(file),
    };
  }

  async function checkOnce(): Promise<SandboxCheck> {
    const found = program();
    if ("missing" in found) return { ok: false, reason: found.missing };
    const result = await checkSandbox({
      ...found,
      folder: () => files.folder(),
      wrap: (a, c, access) => wrapWith(found, a, c, access),
      run,
    });
    if (result.ok) proven = found;
    return result;
  }

  function keepOnlyPass(result: SandboxCheck): SandboxCheck {
    if (!result.ok) verdict = undefined;
    return result;
  }

  return {
    check() {
      verdict ??= checkOnce()
        .catch((): SandboxCheck => ({ ok: false, reason: NOT_STARTED }))
        .then(keepOnlyPass);
      return verdict;
    },
    objection: (c) => temporaryFolderObjection(c, platform === "darwin" ? "darwin" : "linux"),
    wrap: async (a, c, access) => wrapWith(proven ?? program(), a, c, access),
  };
}

/** The sandbox of a host that cannot confine at all: every read-only session is refused. */
export function noAgentSandbox(reason: string): AgentSandbox {
  return {
    check: async () => ({ ok: false, reason }),
    objection: () => reason,
    wrap: () => Promise.reject(new Error(reason)),
  };
}
