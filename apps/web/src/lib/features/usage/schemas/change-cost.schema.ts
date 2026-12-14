import * as v from "valibot";

export const changeCostRefSchema = v.object({
  projectId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  changeId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
});

export type ChangeCostRef = v.InferOutput<typeof changeCostRefSchema>;
