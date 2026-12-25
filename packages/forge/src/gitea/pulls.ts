import * as v from "valibot";
import {
  domainError,
  err,
  ok,
  withMarker,
  type Async,
  type ForgeErrorCode,
  type MergeResult,
  type NewPullRequest,
  type PullRequest,
  type PullRequestPatch,
  type RepoRef,
} from "@livespec/contracts";
import type { GiteaHttp } from "./http.ts";
import { readComments } from "./issues.ts";
import { GtPullSchema, GtRefsSchema, toHeadBranch, toPullRequest, type GtPull } from "./mapping.ts";
import { repoPath } from "./paths.ts";

type F<T> = Async<T, ForgeErrorCode>;

export const pullPath = (repo: RepoRef, n: number): string => `${repoPath(repo)}/pulls/${n}`;

/**
 * The head the merged pull request of `json` was merged with. When Gitea does not show it, the read
 * is `unavailable` with the branch in its details, never `not-found`, since the pull request exists.
 */
async function readMergedHead(http: GiteaHttp, op: string, repo: RepoRef, json: GtPull): F<string> {
  const name = `refs/pull/${json.number}/head`;
  const answer = await http.request(
    { op, method: "GET", path: `${repoPath(repo)}/git/${name}` },
    v.unknown(),
  );
  if (!answer.ok && answer.error.code !== "not-found") return answer;
  const refs = v.safeParse(GtRefsSchema, answer.ok ? answer.value.body : []);
  const head = refs.success ? refs.output.find(({ ref }) => ref === name) : undefined;
  if (head !== undefined) return ok(head.object.sha);
  const message = `Gitea ${op}: the merged head is not readable`;
  return err(domainError("unavailable", message, toHeadBranch(json)));
}

/** The pull request of `json` with its comments, and its merged head once it is merged. */
async function completePull(
  http: GiteaHttp,
  op: string,
  repo: RepoRef,
  json: GtPull,
): F<PullRequest> {
  const head = json.merged ? await readMergedHead(http, op, repo, json) : ok(json.head.sha);
  if (!head.ok) return head;
  const comments = await readComments(http, op, repo, json.number);
  return comments.ok ? ok(toPullRequest(json, head.value, comments.value)) : comments;
}

export async function createPullRequest(
  http: GiteaHttp,
  marker: string,
  repo: RepoRef,
  pr: NewPullRequest,
): F<PullRequest> {
  const answer = await http.request(
    {
      op: "createPullRequest",
      method: "POST",
      path: `${repoPath(repo)}/pulls`,
      body: { head: pr.head, base: pr.base, title: pr.title, body: withMarker(marker, pr.body) },
    },
    GtPullSchema,
  );
  if (!answer.ok) return answer;
  const json = answer.value.body;
  return ok(toPullRequest(json, json.head.sha, []));
}

export async function updatePullRequest(
  http: GiteaHttp,
  marker: string,
  repo: RepoRef,
  n: number,
  patch: PullRequestPatch,
): F<PullRequest> {
  const body: Record<string, string> = {};
  if (patch.title !== undefined) body["title"] = patch.title;
  if (patch.body !== undefined) body["body"] = withMarker(marker, patch.body);
  const answer = await http.request(
    { op: "updatePullRequest", method: "PATCH", path: pullPath(repo, n), body },
    GtPullSchema,
  );
  return answer.ok ? completePull(http, "updatePullRequest", repo, answer.value.body) : answer;
}

export async function getPullRequest(http: GiteaHttp, repo: RepoRef, n: number): F<PullRequest> {
  const answer = await http.request(
    { op: "getPullRequest", method: "GET", path: pullPath(repo, n) },
    GtPullSchema,
  );
  return answer.ok ? completePull(http, "getPullRequest", repo, answer.value.body) : answer;
}

export async function closePullRequest(http: GiteaHttp, repo: RepoRef, n: number): F<void> {
  const answer = await http.request(
    { op: "closePullRequest", method: "PATCH", path: pullPath(repo, n), body: { state: "closed" } },
    v.unknown(),
  );
  return answer.ok ? ok(undefined) : answer;
}

const readPull = (http: GiteaHttp, repo: RepoRef, n: number) =>
  http.request({ op: "squashMerge", method: "GET", path: pullPath(repo, n) }, GtPullSchema);

export async function squashMerge(
  http: GiteaHttp,
  repo: RepoRef,
  n: number,
  opts: { readonly expectedHeadSha: string; readonly title: string; readonly message: string },
): F<MergeResult> {
  const before = await readPull(http, repo, n);
  if (!before.ok) return before;
  const { merged: isMerged, state, head } = before.value.body;
  if (isMerged || state !== "open" || head.sha !== opts.expectedHeadSha) {
    return err(
      domainError("conflict", "Gitea squashMerge: pull request is not open at the expected head"),
    );
  }
  const merged = await http.request(
    {
      op: "squashMerge",
      method: "POST",
      path: `${pullPath(repo, n)}/merge`,
      body: {
        do: "squash",
        head_commit_id: opts.expectedHeadSha,
        merge_title_field: opts.title,
        merge_message_field: opts.message,
      },
    },
    v.unknown(),
  );
  if (!merged.ok) return merged;
  const after = await readPull(http, repo, n);
  if (!after.ok) return after;
  const sha = after.value.body.merge_commit_sha;
  if (typeof sha !== "string" || sha === "") {
    return err(domainError("unavailable", "Gitea squashMerge: the merge commit is not readable"));
  }
  return ok({ sha });
}
