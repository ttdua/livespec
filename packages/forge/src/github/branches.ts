import * as v from "valibot";
import {
  domainError,
  err,
  ok,
  type Async,
  type ForgeErrorCode,
  type RepoRef,
} from "@livespec/contracts";
import type { GithubHttp } from "./http.ts";
import { repoPath } from "./paths.ts";
import { NOT_SHOWN, type RequiredName } from "../rest/required-checks.ts";

const BranchSchema = v.object({
  protection: v.nullish(
    v.object({
      required_status_checks: v.nullish(v.object({ contexts: v.nullish(v.array(v.string())) })),
    }),
  ),
});

const REQUIRED_RULE = "required_status_checks";

/** A rule that applies to a branch, read as the check names it requires. */
const RuleSchema = v.union([
  v.pipe(
    v.object({
      type: v.literal(REQUIRED_RULE),
      parameters: v.object({
        required_status_checks: v.array(v.object({ context: v.string() })),
      }),
    }),
    v.transform((rule) => rule.parameters.required_status_checks.map((c) => c.context)),
  ),
  v.pipe(
    v.object({ type: v.pipe(v.string(), v.notValue(REQUIRED_RULE)) }),
    v.transform((): string[] => []),
  ),
]);

const exactName = (name: string): RequiredName => ({ name, matches: (check) => check === name });

/**
 * The checks required to merge into `base`, from its protection and from the rules that apply to
 * it. A source the connection is not shown adds none.
 */
export async function readRequiredChecks(
  http: GithubHttp,
  repo: RepoRef,
  base: string,
): Async<readonly RequiredName[], ForgeErrorCode> {
  const branch = encodeURIComponent(base);
  const protection = await http.request(
    { op: "getChecks", method: "GET", path: `${repoPath(repo)}/branches/${branch}` },
    BranchSchema,
    NOT_SHOWN,
  );
  if (!protection.ok) return protection;
  const rules = await http.all(
    { op: "getChecks", method: "GET", path: `${repoPath(repo)}/rules/branches/${branch}` },
    { atCap: "fail", emptyOn: NOT_SHOWN.statuses, schema: v.array(RuleSchema) },
  );
  if (!rules.ok) return rules;
  const contexts =
    protection.value.kind === "ok"
      ? (protection.value.body.protection?.required_status_checks?.contexts ?? [])
      : [];
  return ok([...contexts, ...rules.value.flat()].map(exactName));
}

/** Deletes a branch; a branch that does not exist succeeds. */
export async function deleteBranch(
  http: GithubHttp,
  repo: RepoRef,
  branch: string,
): Async<void, ForgeErrorCode> {
  const ref = branch.split("/").map(encodeURIComponent).join("/");
  const answer = await http.request(
    { op: "deleteBranch", method: "DELETE", path: `${repoPath(repo)}/git/refs/heads/${ref}` },
    v.unknown(),
    {
      statuses: [404, 422],
      schema: v.fallback(v.optional(v.object({ message: v.optional(v.string()) })), undefined),
    },
  );
  if (!answer.ok) return answer;
  if (answer.value.kind !== "expected" || answer.value.status === 404) return ok(undefined);
  const gone = answer.value.body?.message?.includes("Reference does not exist") === true;
  return gone ? ok(undefined) : err(domainError("invalid", "GitHub deleteBranch answered 422"));
}
