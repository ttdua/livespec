import { PROJECT_MODES } from "@livespec/contracts";
import * as v from "valibot";
import { shownVersion } from "./fields.ts";
import { projectIdSchema } from "./project-id.schema.ts";

export const projectModelsSchema = v.object({
  projectId: projectIdSchema,
  expectedVersion: shownVersion,
  mode: v.picklist(PROJECT_MODES),
  frontier: v.optional(v.boolean(), false),
});
export type ProjectModelsForm = v.InferOutput<typeof projectModelsSchema>;
