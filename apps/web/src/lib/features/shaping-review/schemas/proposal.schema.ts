import { parseId, PRIORITIES, type ChangeId } from "@livespec/contracts";
import * as v from "valibot";
import { requestIdSchema } from "#lib/features/requests/domain.ts";

const changeId = v.custom<ChangeId>(
  (value) => typeof value === "string" && parseId("change", value).ok,
);

const dependency = v.union([
  v.strictObject({ proposed: v.pipe(v.number(), v.integer()) }),
  v.strictObject({ change: changeId }),
]);

export const proposalEditsSchema = v.array(
  v.object({
    base: v.string(),
    priority: v.picklist(PRIORITIES),
    dependsOn: v.array(dependency),
  }),
);

export const previewNamesSchema = v.object({
  requestId: requestIdSchema,
  edits: proposalEditsSchema,
});
