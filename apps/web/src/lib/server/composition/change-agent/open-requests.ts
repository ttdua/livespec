import type { ProjectId } from "@livespec/contracts";
import type { OpenRequestStatus } from "@livespec/mcp";
import type { ItemRef, RequestRow, RequestsService } from "@livespec/requests";

type Requests = Pick<RequestsService, "listByItem" | "get">;

async function requestedChangesOf(
  requests: Requests,
  { id }: RequestRow,
): Promise<OpenRequestStatus["requestedChanges"]> {
  const found = await requests.get(id);
  if (!found.ok) return undefined;
  const round = found.value.rounds.findLast((r) => r.outcome === "changes-requested");
  return round === undefined
    ? undefined
    : { notes: round.notes ?? "", comments: round.comments ?? [] };
}

async function statusOfRow(requests: Requests, row: RequestRow): Promise<OpenRequestStatus> {
  const listed = { id: row.id, kind: row.kind, title: row.ask };
  if (!row.awaitingRevision) return listed;
  const requestedChanges = await requestedChangesOf(requests, row);
  return {
    ...listed,
    awaitingRevision: true,
    ...(requestedChanges === undefined ? {} : { requestedChanges }),
  };
}

/**
 * The open requests about an item, oldest first. One that awaits a revision carries what the user
 * asked for in its last round closed with Request changes; only those are read one by one.
 */
export async function openRequestsOf(
  requests: Requests,
  projectId: ProjectId,
  item: ItemRef,
): Promise<readonly OpenRequestStatus[]> {
  const rows = await requests.listByItem(projectId, item);
  return Promise.all(
    rows.filter((row) => row.state === "open").map((row) => statusOfRow(requests, row)),
  );
}
