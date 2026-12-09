import {
  ok,
  type Async,
  type CheckSummary,
  type ForgeErrorCode,
  type RepoRef,
} from "@livespec/contracts";
import type { GiteaHttp } from "./http.ts";
import { toCheckRun, type GtPull, type GtStatus } from "./mapping.ts";
import { pullPath } from "./pulls.ts";
import { repoPath } from "./paths.ts";
import { summarise } from "../rest/summary.ts";

/** Commit statuses of the head commit of a pull request; the combined state is ignored. */
export async function getChecks(
  http: GiteaHttp,
  repo: RepoRef,
  n: number,
): Async<CheckSummary, ForgeErrorCode> {
  const pull = await http.request<GtPull>({
    op: "getChecks",
    method: "GET",
    path: pullPath(repo, n),
  });
  if (!pull.ok) return pull;
  const sha = encodeURIComponent(pull.value.body.head.sha);
  const statuses = await http.all<GtStatus>(
    { op: "getChecks", method: "GET", path: `${repoPath(repo)}/commits/${sha}/status` },
    { atCap: "fail", items: (b) => (b as { statuses: readonly GtStatus[] | null }).statuses ?? [] },
  );
  return statuses.ok ? ok(summarise(statuses.value.map(toCheckRun))) : statuses;
}
