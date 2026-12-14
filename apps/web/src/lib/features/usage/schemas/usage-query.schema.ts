import { USAGE_GROUPINGS } from "@livespec/usage";
import * as v from "valibot";
import { USAGE_WINDOWS } from "../domain/window.ts";

const windowSchema = v.picklist(USAGE_WINDOWS);
const groupingSchema = v.picklist(USAGE_GROUPINGS);
const idSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(64));

export const costsArgSchema = v.object({
  window: windowSchema,
  timeZone: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  projectId: v.optional(idSchema),
  changeId: v.optional(idSchema),
  groupBy: groupingSchema,
  stackBy: v.optional(groupingSchema),
});

export const workflowArgSchema = v.object({
  window: windowSchema,
  projectId: v.optional(idSchema),
  changeId: v.optional(idSchema),
});

export const scopesArgSchema = v.object({ projectId: v.optional(idSchema) });

export type CostsArg = v.InferOutput<typeof costsArgSchema>;
export type WorkflowArg = v.InferOutput<typeof workflowArgSchema>;
