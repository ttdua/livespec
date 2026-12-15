import * as v from "valibot";

export const boardActionSchema = v.object({ projectId: v.string(), changeId: v.string() });
