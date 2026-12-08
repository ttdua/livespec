import type { Async } from "@livespec/contracts";
import type { CheckFailureCode, ProbeReport, WorkerAgent } from "../domain/values.ts";

/** Starts an agent command and reads the models and thinking levels it advertises. */
export interface AgentProbe {
  check(agent: WorkerAgent, options?: { timeoutMs?: number }): Async<ProbeReport, CheckFailureCode>;
}
