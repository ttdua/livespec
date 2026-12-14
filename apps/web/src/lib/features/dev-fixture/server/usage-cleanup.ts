import type { ProjectId } from "@livespec/contracts";
import type { Store } from "#lib/server/composition/tokens.ts";

/** Deletes the usage records and change facts of the projects; `UsagePort` has no such delete. */
export async function clearProjectUsage(
  db: Store,
  projectIds: readonly ProjectId[],
): Promise<void> {
  if (projectIds.length === 0) return;
  await db.deleteFrom("usage_records").where("project_id", "in", projectIds).execute();
  await db.deleteFrom("usage_change_events").where("project_id", "in", projectIds).execute();
}
