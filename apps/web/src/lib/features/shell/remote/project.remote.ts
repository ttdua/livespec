import { error } from "@sveltejs/kit";
import { getRequestEvent, query } from "$app/server";
import { ProjectsToken } from "#lib/server/composition/tokens.ts";
import { projectIdSchema } from "../schemas/project-id.schema.ts";
import { projectSummary } from "../server/project.service.ts";

export const getProject = query(projectIdSchema, async (raw) => {
  const project = await projectSummary(getRequestEvent().locals.scope.resolve(ProjectsToken), raw);
  if (project === null) error(404, "Project not found");
  return project;
});
