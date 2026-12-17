import * as v from "valibot";

const projectIdSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(64));

export const resolveRefArgSchema = v.object({
  projectId: projectIdSchema,
  /** The reference text, `ref:<kind>/<id>@<version>`. */
  ref: v.pipe(v.string(), v.minLength(1), v.maxLength(500)),
});

export const resolveForgeItemArgSchema = v.object({
  projectId: projectIdSchema,
  kind: v.picklist(["issue", "pull-request"]),
  number: v.pipe(v.number(), v.integer(), v.minValue(1)),
});

export type ResolveRefArg = v.InferOutput<typeof resolveRefArgSchema>;
export type ResolveForgeItemArg = v.InferOutput<typeof resolveForgeItemArgSchema>;
