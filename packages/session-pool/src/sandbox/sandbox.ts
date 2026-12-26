import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import type { Logger, SessionConfinement } from "@livespec/contracts";
import type { SandboxAccess } from "../domain/sandbox-access.ts";
import {
  bunSandboxRunner,
  checkSandbox,
  failedUnexpectedly,
  type AgentCommand,
  type SandboxCheck,
  type SandboxRunner,
} from "./check.ts";
import { agentAccess } from "./agent-access.ts";
import { temporaryFolderObjection } from "./confinement.ts";
import { withoutReplaced } from "./existing-paths.ts";
import { listGitConfigFiles, hostPaths, systemReads } from "./host-paths.ts";
import { profileFiles } from "./profile-files.ts";
import { nonoProfile } from "./profile.ts";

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
   * sandbox program; with a `SandboxRefusal` when `access` is too wide or would open a locked path
   * or a program folder, or when a path holds a control character. Also rejects when a path that
   * limits or widens what is opened cannot be checked, except a folder of `path` and a git file:
   * one that cannot be checked is left out with a warning.
   */
  wrap(
    a: AgentCommand & { readonly path: string },
    c: SessionConfinement,
    access: SandboxAccess,
  ): Promise<WrappedCommand>;
};

type Platform = "darwin" | "linux";
type Program = { platform: Platform; nono: string } | { missing: string };

/**
 * The sandbox of this host: `nono` on macOS and Linux. `env` is where `nono` and git are looked up
 * and what they run with; its `HOME` is expected to name `home`, by default the user's home folder.
 */
export function createAgentSandbox(o: {
  dataDir: string;
  logger: Logger;
  env: Readonly<Record<string, string | undefined>>;
  home?: string;
  platform?: NodeJS.Platform;
  which?: (name: string) => string | null;
  run?: SandboxRunner;
  gitConfigFiles?: () => Promise<readonly string[]>;
}): AgentSandbox {
  const platform = o.platform ?? process.platform;
  const which = o.which ?? ((name: string) => Bun.which(name, { PATH: o.env.PATH ?? "" }));
  const run = o.run ?? bunSandboxRunner(o.env);
  const gitConfigFiles = o.gitConfigFiles ?? (() => listGitConfigFiles(o.env));
  const files = profileFiles(o.dataDir, o.logger);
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
    const present = await agentAccess(access, home, c.lockedPaths);
    const host = await hostPaths({
      home,
      path: a.path,
      command: a.command,
      gitConfigFiles,
      logger: o.logger,
    });
    const system = await systemReads(found.platform);
    const profile = nonoProfile({
      platform: found.platform,
      home,
      confinement: await withoutReplaced(c),
      access: present,
      host: { ...host, read: [...new Set([...host.read, ...system])] },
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
      path: o.env.PATH ?? "",
      folder: () => files.folder(),
      wrap: (a, c, access) => wrapWith(found, a, c, access),
      run,
      logger: o.logger,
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
        .catch((error: unknown) => failedUnexpectedly(o.logger, error))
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
