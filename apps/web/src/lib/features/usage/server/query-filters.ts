import {
  domainError,
  err,
  ok,
  parseId,
  type ChangeId,
  type DomainError,
  type ProjectId,
  type Result,
} from "@livespec/contracts";

export type QueryFilters = { projectId?: ProjectId; changeId?: ChangeId };

/** The project and change ids of a query argument; a malformed id is refused, never dropped. */
export function filterIds(arg: {
  projectId?: string | undefined;
  changeId?: string | undefined;
}): Result<QueryFilters, DomainError<"invalid-query">> {
  const filters: QueryFilters = {};
  if (arg.projectId !== undefined) {
    const project = parseId("project", arg.projectId);
    if (!project.ok) return err(domainError("invalid-query", "invalid project id"));
    filters.projectId = project.value;
  }
  if (arg.changeId !== undefined) {
    const change = parseId("change", arg.changeId);
    if (!change.ok) return err(domainError("invalid-query", "invalid change id"));
    filters.changeId = change.value;
  }
  return ok(filters);
}
