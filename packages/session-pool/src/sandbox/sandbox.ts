import type { SessionConfinement } from "@livespec/contracts";
import {
  bunSandboxRunner,
  checkSandbox,
  NOT_STARTED,
  type SandboxCheck,
  type SandboxRunner,
} from "./check.ts";
import { sandboxCommand, type AgentCommand } from "./command.ts";

export type { SandboxCheck, SandboxRunner } from "./check.ts";
export type { AgentCommand } from "./command.ts";

export type AgentSandbox = {
  /** Whether the sandbox works on this host. A pass is kept; never rejects. */
  check(): Promise<SandboxCheck>;
  /** The command inside the sandbox; throws when this host has none. */
  wrap(a: AgentCommand, c: SessionConfinement): AgentCommand;
};

type Program = { platform: "darwin" | "linux"; bwrap: string } | { missing: string };

/** The OS sandbox of this host: `sandbox-exec` on macOS, `bwrap` on Linux. */
export function createAgentSandbox(
  o: {
    platform?: NodeJS.Platform;
    which?: (name: string) => string | null;
    run?: SandboxRunner;
  } = {},
): AgentSandbox {
  const platform = o.platform ?? process.platform;
  const which = o.which ?? ((name: string) => Bun.which(name));
  const run = o.run ?? bunSandboxRunner;
  let verdict: Promise<SandboxCheck> | undefined;

  /** Looked up on each use, so a `bwrap` installed later is found. */
  function program(): Program {
    if (platform === "darwin") return { platform, bwrap: "" };
    if (platform !== "linux") return { missing: `sandboxes are not supported on ${platform}` };
    const bwrap = which("bwrap");
    return bwrap === null ? { missing: "bwrap is not installed" } : { platform, bwrap };
  }

  function wrap(a: AgentCommand, c: SessionConfinement): AgentCommand {
    const found = program();
    if ("missing" in found) throw new Error(found.missing);
    return sandboxCommand(found.platform, a, c, found.bwrap);
  }

  async function checkOnce(): Promise<SandboxCheck> {
    const found = program();
    return "missing" in found ? { ok: false, reason: found.missing } : checkSandbox(wrap, run);
  }

  function check(): Promise<SandboxCheck> {
    verdict ??= checkOnce()
      // A throwing lookup is a failed check too; the reason stays fixed.
      .catch((): SandboxCheck => ({ ok: false, reason: NOT_STARTED }))
      .then((result) => {
        // Only a pass is kept, so a repaired host is noticed without a restart.
        if (!result.ok) verdict = undefined;
        return result;
      });
    return verdict;
  }

  return { check, wrap };
}
