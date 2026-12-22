import type { ProjectId } from "@livespec/contracts";
import type { ProjectDirectory } from "../../src/ports.ts";

export class InMemoryProjectDirectory implements ProjectDirectory {
  private readonly known: ReadonlySet<ProjectId>;
  constructor(ids: readonly ProjectId[]) {
    this.known = new Set(ids);
  }

  async exists(id: ProjectId): Promise<boolean> {
    return this.known.has(id);
  }
}
