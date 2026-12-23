import type { ProjectId } from "@livespec/contracts";
import type { Holder } from "@livespec/projects";
import type { HolderSource } from "../../src/server/ports.ts";

export class InMemoryHolderSource implements HolderSource {
  private readonly byProject = new Map<string, Holder[]>();

  add(projectId: ProjectId, holder: Holder): void {
    this.byProject.set(projectId, [...(this.byProject.get(projectId) ?? []), holder]);
  }

  async holders(projectId: ProjectId): Promise<readonly Holder[]> {
    return [...(this.byProject.get(projectId) ?? [])];
  }
}
