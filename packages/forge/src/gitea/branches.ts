import * as v from "valibot";
import { ok, type Async, type ForgeErrorCode, type RepoRef } from "@livespec/contracts";
import type { GiteaHttp } from "./http.ts";
import { contextMatcher } from "./context-glob.ts";
import { repoPath } from "./paths.ts";
import { shownOr, type RequiredName } from "../rest/required-checks.ts";

const BranchSchema = v.object({
  enable_status_check: v.nullish(v.boolean()),
  status_check_contexts: v.nullish(v.array(v.string())),
});

/** The checks required to merge into `base`; empty when the connection is not shown them. */
export async function readRequiredChecks(
  http: GiteaHttp,
  repo: RepoRef,
  base: string,
): Async<readonly RequiredName[], ForgeErrorCode> {
  const answer = shownOr(
    await http.request(
      {
        op: "getChecks",
        method: "GET",
        path: `${repoPath(repo)}/branches/${encodeURIComponent(base)}`,
      },
      BranchSchema,
    ),
    undefined,
  );
  if (!answer.ok) return answer;
  const branch = answer.value?.body;
  const patterns = branch?.enable_status_check === true ? (branch.status_check_contexts ?? []) : [];
  return ok(patterns.map((name) => ({ name, matches: contextMatcher(name) })));
}

/** Deletes a branch; a branch that does not exist succeeds. */
export async function deleteBranch(
  http: GiteaHttp,
  repo: RepoRef,
  branch: string,
): Async<void, ForgeErrorCode> {
  const name = branch.split("/").map(encodeURIComponent).join("/");
  const answer = await http.request(
    { op: "deleteBranch", method: "DELETE", path: `${repoPath(repo)}/branches/${name}` },
    v.unknown(),
  );
  if (!answer.ok) return answer.error.code === "not-found" ? ok(undefined) : answer;
  return ok(undefined);
}
