import { domainError, err, ok } from "@livespec/contracts";
import type { AgentProbe } from "../ports.ts";
import { mapProbeError, ProbeFailure } from "./map-error.ts";
import { startAgentProcess, type AgentProcess } from "./process.ts";
import { runProbeSession } from "./session.ts";

const DEFAULT_TIMEOUT_MS = 30_000;

/** Probe that talks real ACP v1 to the agent's command over stdio. */
export function createAcpProbe(internal: { onSpawn?: (cwd: string) => void } = {}): AgentProbe {
  return {
    async check(agent, options) {
      const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      let proc: AgentProcess | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        proc = await startAgentProcess(agent, internal.onSpawn);
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(new ProbeFailure("timeout", `agent did not finish within ${timeoutMs} ms`)),
            timeoutMs,
          );
        });
        const report = await Promise.race([runProbeSession(proc), proc.failed, timeout]);
        return ok(report);
      } catch (cause) {
        const failure = mapProbeError(cause, proc?.stderrTail() ?? "");
        return err(domainError(failure.code, failure.message));
      } finally {
        clearTimeout(timer);
        await proc?.dispose();
      }
    },
  };
}
