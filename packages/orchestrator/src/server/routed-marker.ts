import type { ProjectId } from "@livespec/contracts";
import type { RoutingRecord } from "@livespec/inputs";
import { routingAttempt } from "../domain/attempt.ts";
import type { OrchestratorDeps } from "./deps.ts";

/**
 * Marks the messages among `ids` that have a routing record, at the attempt of the record, from
 * one `routing.list` and one `markRouted`; returns the ids found routed. A throw of
 * `routing.list` propagates like any other `routing.list` failure.
 */
export async function markRoutedFromLog(
  deps: Pick<OrchestratorDeps, "routing" | "chat">,
  projectId: ProjectId,
  ids: readonly string[],
): Promise<ReadonlySet<string>> {
  if (ids.length === 0) return new Set();
  const records = await deps.routing.list(projectId, ids);
  const routed = ids.flatMap((id, i) => {
    const record = records[i];
    return record === undefined ? [] : [{ id, attempt: routingAttempt(record) }];
  });
  await deps.chat.markRouted(projectId, routed);
  return new Set(routed.map((r) => r.id));
}

/** Marks the message of a record the routing log just stored, at the record's attempt. */
export async function markRecordRouted(
  deps: Pick<OrchestratorDeps, "chat">,
  record: RoutingRecord,
): Promise<void> {
  await deps.chat.markRouted(record.projectId, [
    { id: record.messageId, attempt: routingAttempt(record) },
  ]);
}
