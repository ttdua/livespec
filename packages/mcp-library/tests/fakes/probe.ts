import { domainError, err, type Async, type McpServerSpec, type Result } from "@livespec/contracts";
import type { DomainError } from "@livespec/contracts";
import type { ToolInfo } from "../../src/domain/values.ts";
import type { McpProbe, ProbeErrorCode } from "../../src/ports.ts";

type Outcome = Result<readonly ToolInfo[], DomainError<ProbeErrorCode>>;

export class ScriptedProbe implements McpProbe {
  readonly calls: { spec: McpServerSpec; timeoutMs: number }[] = [];
  private readonly scripted = new Map<string, Outcome>();

  script(name: string, outcome: Outcome): void {
    this.scripted.set(name, outcome);
  }

  async listTools(
    spec: McpServerSpec,
    o: { timeoutMs: number },
  ): Async<readonly ToolInfo[], ProbeErrorCode> {
    this.calls.push({ spec, timeoutMs: o.timeoutMs });
    return this.scripted.get(spec.name) ?? err(domainError("start-failed", "no script"));
  }
}
