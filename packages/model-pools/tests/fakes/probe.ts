import { domainError, err, type DomainError, type Result } from "@livespec/contracts";
import type { AgentProbe } from "../../src/adapters/ports.ts";
import type { CheckFailureCode, ProbeReport, WorkerAgent } from "../../src/domain/values.ts";

type Scripted = Result<ProbeReport, DomainError<CheckFailureCode>>;

/** Probe that answers from a script keyed by agent id, and records every call. */
export class ScriptedAgentProbe implements AgentProbe {
  readonly calls: { agent: WorkerAgent; options?: { timeoutMs?: number } }[] = [];

  constructor(private readonly script: Record<string, Scripted>) {}

  async check(agent: WorkerAgent, options?: { timeoutMs?: number }): Promise<Scripted> {
    this.calls.push(options === undefined ? { agent } : { agent, options });
    return (
      this.script[agent.id] ??
      err(domainError("protocol-error", `no scripted probe result for agent ${agent.id}`))
    );
  }
}
