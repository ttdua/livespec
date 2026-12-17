import { getRequestEvent, query } from "$app/server";
import {
  ProjectForgeToken,
  ProjectsToken,
  ReferenceSearchToken,
} from "#lib/server/composition/tokens.ts";
import { error } from "@sveltejs/kit";
import { resolveForgeItemArgSchema, resolveRefArgSchema } from "../schemas/references.schema.ts";
import { createReferencesService, UNKNOWN_PROJECT } from "../server/references.service.ts";

const service = () => {
  const { scope } = getRequestEvent().locals;
  return createReferencesService({
    search: scope.resolve(ReferenceSearchToken),
    projects: scope.resolve(ProjectsToken),
    forge: scope.resolve(ProjectForgeToken),
  });
};

/** Every chip of a render, one `resolveMany` per project. */
export const resolveRef = query.batch(resolveRefArgSchema, async (args) => {
  const views = await service().resolveRefs(args);
  if (views === UNKNOWN_PROJECT) error(404, "project not found");
  return (_arg, index) => views[index];
});

/** Every forge chip of a render, one open items list per project. */
export const resolveForgeItem = query.batch(resolveForgeItemArgSchema, async (args) => {
  const views = await service().resolveForgeItems(args);
  if (views === UNKNOWN_PROJECT) error(404, "project not found");
  return (_arg, index) => views[index];
});
