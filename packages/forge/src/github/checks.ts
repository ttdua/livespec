import {
  isRecord,
  ok,
  type Async,
  type CheckSummary,
  type ForgeErrorCode,
  type RepoRef,
} from "@livespec/contracts";
import type { GithubHttp } from "./http.ts";
import { summarise } from "../rest/summary.ts";
import { toCheckRuns, type GhCheckRun, type GhPull, type GhStatus } from "./mapping.ts";
import { repoPath } from "./paths.ts";

/** Check-run list of a `check-runs` response body; a non-list throws (the caller reports unavailable). */
function checkRunsOf(body: unknown): readonly GhCheckRun[] {
  const runs = isRecord(body) ? body["check_runs"] : undefined;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- element shape trusted from the GitHub API, as for `request<T>`
  if (!Array.isArray(runs)) throw new Error("check_runs is not a list");
  return runs as readonly GhCheckRun[];
}

/** Check runs and commit statuses of the head commit of a pull request. */
export async function getChecks(
  http: GithubHttp,
  repo: RepoRef,
  n: number,
): Async<CheckSummary, ForgeErrorCode> {
  const pull = await http.request<GhPull>({
    op: "getChecks",
    method: "GET",
    path: `${repoPath(repo)}/pulls/${n}`,
  });
  if (!pull.ok) return pull;
  const commit = `${repoPath(repo)}/commits/${encodeURIComponent(pull.value.body.head.sha)}`;
  const runs = await http.all<GhCheckRun>(
    { op: "getChecks", method: "GET", path: `${commit}/check-runs` },
    { atCap: "fail", items: checkRunsOf },
  );
  if (!runs.ok) return runs;
  const statuses = await http.request<{ readonly statuses: readonly GhStatus[] }>({
    op: "getChecks",
    method: "GET",
    path: `${commit}/status`,
    query: { per_page: "100" },
  });
  return statuses.ok
    ? ok(summarise(toCheckRuns(runs.value, statuses.value.body.statuses)))
    : statuses;
}
