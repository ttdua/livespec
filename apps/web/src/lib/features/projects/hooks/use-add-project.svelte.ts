import { addProject, getOrchestratorModels } from "../remote/projects.remote.ts";
import { addProjectSchema } from "../schemas/add-project.schema.ts";
import { useRepositorySearch, type RepositorySearchView } from "./use-repository-search.svelte.ts";

export interface AddProjectView {
  readonly fields: typeof addProject.fields;
  readonly form: ReturnType<typeof addProject.preflight>;
  readonly pending: boolean;
  readonly search: RepositorySearchView;
  readonly models: ReturnType<typeof getOrchestratorModels>;
}

class AddProjectState implements AddProjectView {
  readonly search: RepositorySearchView;

  constructor() {
    this.search = useRepositorySearch(() => this.fields.connection.value() ?? "");
  }

  get fields() {
    return addProject.fields;
  }

  get form() {
    return addProject.preflight(addProjectSchema);
  }

  get pending() {
    return addProject.pending > 0;
  }

  get models() {
    return getOrchestratorModels();
  }
}

export function useAddProject(): AddProjectView {
  return new AddProjectState();
}
