import { FORGE_ITEM_KINDS } from "@livespec/references";
import * as v from "valibot";
import { projectIdSchema } from "#lib/features/shell/domain.ts";

export const resolveRefArgSchema = v.object({
  projectId: projectIdSchema,
  /** The reference text, `ref:<kind>/<id>@<version>`. */
  ref: v.pipe(v.string(), v.minLength(1), v.maxLength(500)),
});

const MAX_ITEM_NUMBER = 999_999_999;

const forgeItemEntries = {
  kind: v.picklist(FORGE_ITEM_KINDS),
  number: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(MAX_ITEM_NUMBER)),
};

export const resolveForgeItemArgSchema = v.object({
  projectId: projectIdSchema,
  ...forgeItemEntries,
});

export const refreshForgeItemsSchema = v.object({
  projectId: projectIdSchema,
  items: v.pipe(v.array(v.object(forgeItemEntries)), v.minLength(1), v.maxLength(100)),
  /** `true` reads the forge whatever the age of the copies. */
  force: v.boolean(),
});

export type ResolveRefArg = v.InferOutput<typeof resolveRefArgSchema>;
export type ResolveForgeItemArg = v.InferOutput<typeof resolveForgeItemArgSchema>;
