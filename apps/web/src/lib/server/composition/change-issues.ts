import type { RoutingLog } from "@livespec/inputs";
import type { ChangeIssuesRead } from "@livespec/orchestrator";
import type { ShapingsService } from "@livespec/shapings";

/** A change's issues from approved Shapings and from routing links, distinct and ascending. */
export function mergedChangeIssues(
  shapings: Pick<ShapingsService, "changeIssues">,
  routing: Pick<RoutingLog, "changeIssues">,
): ChangeIssuesRead {
  return async (projectId) => {
    const [covered, linked] = await Promise.all([
      shapings.changeIssues(projectId),
      routing.changeIssues(projectId),
    ]);
    const merged = new Map(covered);
    for (const [changeId, issues] of linked) {
      const all = new Set([...(merged.get(changeId) ?? []), ...issues]);
      merged.set(
        changeId,
        [...all].toSorted((a, b) => a - b),
      );
    }
    return merged;
  };
}
