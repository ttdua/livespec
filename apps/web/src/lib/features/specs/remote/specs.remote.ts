import { error } from "@sveltejs/kit";
import { getRequestEvent, query } from "$app/server";
import { appScope } from "#lib/server/composition/app-scope.ts";
import { EventBusToken, ProjectsToken, SpecsServiceToken } from "#lib/server/composition/tokens.ts";
import { projectIdSchema } from "../schemas/project-id.schema.ts";
import { specsProjectId } from "../server/project-guard.ts";
import { specsVersions } from "../server/specs-versions.ts";

export const getSpecs = query(projectIdSchema, async (raw) => {
  const scope = getRequestEvent().locals.scope;
  const id = await specsProjectId(raw, scope.resolve(ProjectsToken));
  if (id === null) error(404, "Project not found");
  return scope.resolve(SpecsServiceToken).view(id);
});

/** Live docs version of the project; the page refreshes `getSpecs` when it changes. */
export const watchSpecs = query.live(projectIdSchema, async (raw) => {
  // Read the abort signal before the first await: the request event is gone afterwards.
  const abort = getRequestEvent().request.signal;
  const scope = await appScope();
  const id = await specsProjectId(raw, scope.resolve(ProjectsToken));
  if (id === null) error(404, "Project not found");
  return specsVersions(scope.resolve(SpecsServiceToken), scope.resolve(EventBusToken), id, abort);
});
