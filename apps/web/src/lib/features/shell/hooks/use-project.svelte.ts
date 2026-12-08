import { getProject } from "../remote/project.remote.ts";

export interface ProjectView {
  /** Only valid after `loaded()` resolved; throws before. */
  readonly project: { id: string; name: string };
  /** Resolves with the project; rejects with the 404 of an unknown one (await it at the top of a component). */
  loaded(): Promise<{ id: string; name: string }>;
}

class ProjectState implements ProjectView {
  readonly #query: ReturnType<typeof getProject>;

  constructor(id: () => string) {
    this.#query = $derived(getProject(id()));
  }

  get project(): { id: string; name: string } {
    const current = this.#query.current;
    if (current === undefined) throw new Error("project not loaded");
    return current;
  }

  loaded = (): Promise<{ id: string; name: string }> => this.#query;
}

export function useProject(id: () => string): ProjectView {
  return new ProjectState(id);
}
