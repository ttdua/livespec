import * as v from "valibot";

export const feedArgSchema = v.object({
  projectId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  leaseId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
});
