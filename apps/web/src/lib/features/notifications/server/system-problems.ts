import type { ProjectId } from "@livespec/contracts";
import type { DialogRef } from "#lib/features/dialogs/domain.ts";

export type SystemProblemEvent = Readonly<{
  type: "raised" | "cleared";
  projectId: ProjectId;
  key: string;
  title: string;
  detail: string;
  target: DialogRef;
}>;

export interface SystemProblemFeed {
  subscribe(h: (e: SystemProblemEvent) => void): () => void;
}

export const noSystemProblems: SystemProblemFeed = { subscribe: () => () => {} };

export class InMemorySystemProblems implements SystemProblemFeed {
  readonly #handlers = new Set<(e: SystemProblemEvent) => void>();
  readonly #raised = new Map<string, SystemProblemEvent>();

  subscribe(h: (e: SystemProblemEvent) => void): () => void {
    this.#handlers.add(h);
    return () => {
      this.#handlers.delete(h);
    };
  }

  raise(e: Omit<SystemProblemEvent, "type">): void {
    const event: SystemProblemEvent = { ...e, type: "raised" };
    this.#raised.set(`${e.projectId}/${e.key}`, event);
    this.#emit(event);
  }

  clear(projectId: ProjectId, key: string): void {
    const id = `${projectId}/${key}`;
    const raised = this.#raised.get(id);
    if (raised === undefined) return;
    this.#raised.delete(id);
    this.#emit({ ...raised, type: "cleared" });
  }

  #emit(event: SystemProblemEvent): void {
    for (const h of this.#handlers) h(event);
  }
}
