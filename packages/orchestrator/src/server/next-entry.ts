import type { ProjectId } from "@livespec/contracts";
import type { Routing } from "@livespec/inputs";
import type { OrchestratorDeps } from "./deps.ts";

/** What the entry that replaces `current` takes over: its named issues and the links to keep. */
export type NextEntry = Readonly<{ issues?: readonly number[]; keepLinks: boolean }>;

/** `routing` with the named issues; none named is no field, an empty list stays one. */
export const withIssues = <T extends object>(routing: T, issues: readonly number[] | undefined) =>
  issues === undefined ? routing : { ...routing, issues };

/**
 * A `given` list, also an empty one, replaces the current one. A closed change keeps its links:
 * the routing log does not know change states.
 */
export async function nextEntry(
  deps: Pick<OrchestratorDeps, "changes">,
  current: Routing,
  given?: readonly number[],
): Promise<NextEntry> {
  const left =
    current.changeId === undefined ? undefined : await deps.changes.get(current.changeId);
  return withIssues({ keepLinks: left?.state.stage === "closed" }, given ?? current.issues);
}

/** Stores `routing` as the message's next entry. */
export const redirectEntry = (
  deps: Pick<OrchestratorDeps, "routing">,
  projectId: ProjectId,
  messageId: string,
  routing: object,
  { issues, keepLinks }: NextEntry,
) => deps.routing.redirect(projectId, messageId, withIssues(routing, issues), { keepLinks });
