import * as v from "valibot";
import {
  ok,
  type Async,
  type CheckSummary,
  type ForgeErrorCode,
  type RepoRef,
} from "@livespec/contracts";
import type { GiteaHttp } from "./http.ts";
import { GtPullSchema, GtStatusSchema, toCheckRun } from "./mapping.ts";
import { pullPath } from "./pulls.ts";
import { repoPath } from "./paths.ts";
import { summarise } from "../rest/summary.ts";

/** The `status` endpoint answers its items under `statuses`; `null` lists as empty. */
const StatusesPageSchema = v.pipe(
  v.object({ statuses: v.nullable(v.array(GtStatusSchema)) }),
  v.transform((page) => page.statuses ?? []),
);

/** Commit statuses of the head commit of a pull request; the combined state is ignored. */
export async function getChecks(
  http: GiteaHttp,
  repo: RepoRef,
  n: number,
): Async<CheckSummary, ForgeErrorCode> {
  const pull = await http.request(
    { op: "getChecks", method: "GET", path: pullPath(repo, n) },
    GtPullSchema,
  );
  if (!pull.ok) return pull;
  const sha = encodeURIComponent(pull.value.body.head.sha);
  const statuses = await http.all(
    { op: "getChecks", method: "GET", path: `${repoPath(repo)}/commits/${sha}/status` },
    { atCap: "fail", schema: StatusesPageSchema },
  );
  return statuses.ok ? ok(summarise(statuses.value.map(toCheckRun))) : statuses;
}
