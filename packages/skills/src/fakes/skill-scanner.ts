import type { AgentSkillScanner } from "../ports.ts";

export class StaticSkillScanner implements AgentSkillScanner {
  constructor(private readonly found: readonly string[]) {}

  async names(): Promise<ReadonlySet<string>> {
    return new Set(this.found);
  }
}
