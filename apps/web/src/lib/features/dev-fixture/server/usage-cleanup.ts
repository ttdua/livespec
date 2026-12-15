import type { ProjectId } from "@livespec/contracts";
import type { Store } from "#lib/server/composition/tokens.ts";

/**
 * Deletes the usage records, change facts and request facts of the projects (fixture signals
 * publish `request.opened` for requests that do not exist); `UsagePort` has no such delete.
 */
export async function clearProjectUsage(
  db: Store,
  projectIds: readonly ProjectId[],
): Promise<void> {
  if (projectIds.length === 0) return;
  await db.deleteFrom("usage_records").where("project_id", "in", projectIds).execute();
  await db.deleteFrom("usage_change_events").where("project_id", "in", projectIds).execute();
  await db.deleteFrom("usage_requests").where("project_id", "in", projectIds).execute();
}
