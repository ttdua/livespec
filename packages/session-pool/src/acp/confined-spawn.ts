import type { Logger, SessionConfinement } from "@livespec/contracts";
import type { SandboxAccess } from "../domain/sandbox-access.ts";
import { errorName } from "../error-name.ts";
import { withoutNonoSettings } from "../sandbox/environment.ts";
import type { AgentCommand, WrappedCommand } from "../sandbox/sandbox.ts";
import type { AcpAgentSessionsDeps } from "./adapter.ts";
import type { AgentProcess } from "./protocol.ts";

/**
 * Starts `own` inside the sandbox, with `confinement.tmp` as its temporary folder; answers
 * `undefined`, starting nothing, when `ended` says by then that the start was given up. What the
 * sandbox made for the command is released when the process ends or does not start. Rejects when
 * the command cannot be wrapped or started.
 */
export async function spawnConfined(
  deps: Pick<AcpAgentSessionsDeps, "sandbox" | "spawner" | "logger">,
  a: {
    own: AgentCommand;
    cwd: string;
    env: Record<string, string>;
    confinement: SessionConfinement;
    access: SandboxAccess;
    ended(): boolean;
    /** Called with the process in the same turn that starts it. */
    spawned(proc: AgentProcess): void;
  },
): Promise<AgentProcess | undefined> {
  const env = withoutNonoSettings(a.env);
  const own = { ...a.own, path: env.PATH ?? "" };
  const wrapped = await deps.sandbox.wrap(own, a.confinement, a.access);
  if (a.ended()) {
    await wrapped.release();
    return undefined;
  }
  const { tmp } = a.confinement;
  let proc: AgentProcess;
  try {
    proc = deps.spawner.spawn({
      command: wrapped.command,
      args: wrapped.args,
      cwd: a.cwd,
      env: { ...env, TMPDIR: tmp, TMP: tmp, TEMP: tmp },
    });
  } catch (error) {
    await wrapped.release();
    throw error;
  }
  a.spawned(proc);
  void releaseOnExit(proc, wrapped, deps.logger);
  return proc;
}

async function releaseOnExit(
  proc: AgentProcess,
  wrapped: WrappedCommand,
  logger: Logger,
): Promise<void> {
  await proc.exited.catch((error: unknown) => {
    logger.warn("agent process end not observed", { error: errorName(error) });
  });
  await wrapped.release();
}
