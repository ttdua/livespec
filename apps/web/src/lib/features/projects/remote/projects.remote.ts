import { invalid, redirect } from "@sveltejs/kit";
import { command, form, getRequestEvent, query } from "$app/server";
import { parseId } from "@livespec/contracts";
import { accountRefSchema } from "#lib/features/connections/schemas/account-ref.schema.ts";
import { appScope } from "#lib/server/composition/app-scope.ts";
import {
  CloneJobsToken,
  ForgeConnectionsToken,
  ModelPoolsToken,
  ProjectsToken,
  RepositorySearchToken,
} from "#lib/server/composition/tokens.ts";
import { addProjectSchema } from "../schemas/add-project.schema.ts";
import { projectIdSchema } from "../schemas/project-id.schema.ts";
import { searchSchema } from "../schemas/search.schema.ts";
import { addProject as add } from "../server/add-project.ts";
import { cloneStates, noJob } from "../server/clone-states.ts";
import { projectRows } from "../server/project-rows.ts";
import { searchOutcome } from "../server/repository-results.ts";

const scope = () => getRequestEvent().locals.scope;

export const getProjects = query(() => projectRows(scope().resolve(ProjectsToken)));

export const getOrchestratorModels = query(async () =>
  (await scope().resolve(ModelPoolsToken).listOrchestrator()).map((m) => ({
    modelId: m.ref.modelId,
  })),
);

export const searchRepositories = query(searchSchema, (q) =>
  searchOutcome(scope().resolve(RepositorySearchToken), q),
);

export const refreshRepositories = command(accountRefSchema, async (connection) => {
  scope().resolve(RepositorySearchToken).invalidate(connection);
});

export const addProject = form(addProjectSchema, async (input, issue) => {
  const s = scope();
  const added = await add(
    {
      connections: s.resolve(ForgeConnectionsToken),
      search: s.resolve(RepositorySearchToken),
      pools: s.resolve(ModelPoolsToken),
      projects: s.resolve(ProjectsToken),
      jobs: s.resolve(CloneJobsToken),
    },
    input,
  );
  if (!added.ok) {
    invalid(...added.error.issues.map((i) => issue[i.path](i.message)));
  }
  void getProjects().refresh();
  redirect(303, `/projects/new/${added.value.id}`);
});

export const cloneProgress = query.live(projectIdSchema, async (raw) => {
  // Read the abort signal before the first await: the request event is gone afterwards.
  const abort = getRequestEvent().request.signal;
  const id = parseId("project", raw);
  if (!id.ok) return noJob();
  const app = await appScope();
  return cloneStates(app.resolve(CloneJobsToken), id.value, abort);
});

export const cancelClone = command(projectIdSchema, async (raw) => {
  const id = parseId("project", raw);
  if (!id.ok) return;
  scope().resolve(CloneJobsToken).cancel(id.value);
});
