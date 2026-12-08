import { error } from "@sveltejs/kit";
import { getRequestEvent, query } from "$app/server";
import { string } from "valibot";
import { ProjectsToken } from "#lib/server/composition/tokens.ts";
import { projectSummary } from "../server/project.service.ts";

export const getProject = query(string(), async (raw) => {
  const project = await projectSummary(getRequestEvent().locals.scope.resolve(ProjectsToken), raw);
  if (project === null) error(404, "Project not found");
  return project;
});
