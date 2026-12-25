import * as v from "valibot";
import {
  ok,
  type Async,
  type CheckSummary,
  type ForgeErrorCode,
  type RepoRef,
} from "@livespec/contracts";
import type { GithubHttp } from "./http.ts";
import { readRequiredChecks } from "./branches.ts";
import { markRequired } from "../rest/required-checks.ts";
import { summarise } from "../rest/summary.ts";
import { GhCheckRunSchema, GhPullSchema, GhStatusSchema, toCheckRuns } from "./mapping.ts";
import { repoPath } from "./paths.ts";

/** The `check-runs` list endpoint answers its items under `check_runs`. */
const CheckRunsPageSchema = v.pipe(
  v.object({ check_runs: v.array(GhCheckRunSchema) }),
  v.transform((page) => page.check_runs),
);

/** Check runs and commit statuses of the head commit of a pull request. */
export async function getChecks(
  http: GithubHttp,
  repo: RepoRef,
  n: number,
): Async<CheckSummary, ForgeErrorCode> {
  const pull = await http.request(
    { op: "getChecks", method: "GET", path: `${repoPath(repo)}/pulls/${n}` },
    GhPullSchema,
  );
  if (!pull.ok) return pull;
  const commit = `${repoPath(repo)}/commits/${encodeURIComponent(pull.value.body.head.sha)}`;
  const runs = await http.all(
    { op: "getChecks", method: "GET", path: `${commit}/check-runs` },
    { atCap: "fail", schema: CheckRunsPageSchema },
  );
  if (!runs.ok) return runs;
  const statuses = await http.request(
    { op: "getChecks", method: "GET", path: `${commit}/status`, query: { per_page: "100" } },
    v.object({ statuses: v.array(GhStatusSchema) }),
  );
  if (!statuses.ok) return statuses;
  const required = await readRequiredChecks(http, repo, pull.value.body.base.ref);
  if (!required.ok) return required;
  const checks = toCheckRuns(runs.value, statuses.value.body.statuses);
  return ok(summarise(markRequired(checks, required.value)));
}
