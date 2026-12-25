import { command, getRequestEvent, query, requested } from "$app/server";
import {
  ForgeItemsToken,
  ProjectsToken,
  ReferenceSearchToken,
} from "#lib/server/composition/tokens.ts";
import { error } from "@sveltejs/kit";
import {
  refreshForgeItemsSchema,
  resolveForgeItemArgSchema,
  resolveRefArgSchema,
} from "../schemas/references.schema.ts";
import { createReferencesService, UNKNOWN_PROJECT } from "../server/references.service.ts";

const service = () => {
  const { scope } = getRequestEvent().locals;
  return createReferencesService({
    search: scope.resolve(ReferenceSearchToken),
    projects: scope.resolve(ProjectsToken),
    forgeItems: scope.resolve(ForgeItemsToken),
  });
};

/** Every chip of a render, one `resolveMany` per project. */
export const resolveRef = query.batch(resolveRefArgSchema, async (args) => {
  const views = await service().resolveRefs(args);
  if (views === UNKNOWN_PROJECT) error(404, "project not found");
  return (_arg, index) => views[index];
});

/** Every forge chip of a render, one read of the stored copies per project. */
export const resolveForgeItem = query.batch(resolveForgeItemArgSchema, async (args) => {
  const views = await service().resolveForgeItems(args);
  if (views === UNKNOWN_PROJECT) error(404, "project not found");
  return (_arg, index) => views[index];
});

/** Reads shown forge items and refreshes the `resolveForgeItem` queries the client names. */
export const refreshForgeItems = command(
  refreshForgeItemsSchema,
  async ({ projectId, items, force }) => {
    const refreshed = await service().refresh(projectId, items, force);
    if (refreshed === UNKNOWN_PROJECT) error(404, "project not found");
    await requested(resolveForgeItem, 100).refreshAll();
  },
);
