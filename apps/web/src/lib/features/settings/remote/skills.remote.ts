import { form, getRequestEvent, query } from "$app/server";
import { SkillLibraryToken } from "#lib/server/composition/tokens.ts";
import { sourceFormSchema } from "../schemas/source.schema.ts";
import {
  importSkillSource as importSource,
  skillLibraryView,
  updateSkillSource as updateSource,
} from "../server/skill-library.service.ts";
import { invalidIssues } from "./invalid-issues.ts";
import * as v from "valibot";

const library = () => getRequestEvent().locals.scope.resolve(SkillLibraryToken);

export const getSkillLibrary = query(async () => skillLibraryView(library()));

export const importSkillSource = form(sourceFormSchema, async (spec) => {
  const imported = await importSource(library(), spec);
  if (!imported.ok) invalidIssues(imported.error);
  getSkillLibrary().set(await skillLibraryView(library()));
  return { imported: [...imported.value] };
});

/** One form per source row; the source id is the form id and travels as the `id` field. */
export const updateSkillSource = form(
  v.object({ id: v.pipe(v.number(), v.integer(), v.minValue(1)) }),
  async ({ id }) => {
    const updated = await updateSource(library(), id);
    if (!updated.ok) {
      getSkillLibrary().set(await skillLibraryView(library()));
      invalidIssues(updated.error);
    }
    getSkillLibrary().set(await skillLibraryView(library()));
    return updated.value;
  },
);
