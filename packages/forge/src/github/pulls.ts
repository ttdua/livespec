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
import type { GithubHttp } from "./http.ts";
import { readComments } from "./issues.ts";
import { toPullRequest, type GhPull } from "./mapping.ts";
import { repoPath } from "./paths.ts";

type F<T> = Async<T, ForgeErrorCode>;

const pullPath = (repo: RepoRef, n: number): string => `${repoPath(repo)}/pulls/${n}`;

export async function createPullRequest(
  http: GithubHttp,
  marker: string,
  repo: RepoRef,
  pr: NewPullRequest,
): F<PullRequest> {
  const answer = await http.request<{ readonly message?: string } & GhPull>({
    op: "createPullRequest",
    method: "POST",
    path: `${repoPath(repo)}/pulls`,
    body: {
      title: pr.title,
      body: withMarker(marker, pr.body),
      head: pr.head,
      base: pr.base,
    },
    expect: [422],
  });
  if (!answer.ok) return answer;
  if (answer.value.status === 422) {
    const exists = answer.value.body?.message?.includes("A pull request already exists") === true;
    return err(
      domainError(exists ? "conflict" : "invalid", "GitHub createPullRequest answered 422"),
    );
  }
  return ok(toPullRequest(answer.value.body, []));
}

export async function updatePullRequest(
  http: GithubHttp,
  marker: string,
  repo: RepoRef,
  n: number,
  patch: PullRequestPatch,
): F<PullRequest> {
  const body: Record<string, string> = {};
  if (patch.title !== undefined) body["title"] = patch.title;
  if (patch.body !== undefined) body["body"] = withMarker(marker, patch.body);
  const answer = await http.request<GhPull>({
    op: "updatePullRequest",
    method: "PATCH",
    path: pullPath(repo, n),
    body,
  });
  if (!answer.ok) return answer;
  const comments = await readComments(http, "updatePullRequest", repo, n);
  return comments.ok ? ok(toPullRequest(answer.value.body, comments.value)) : comments;
}

export async function getPullRequest(http: GithubHttp, repo: RepoRef, n: number): F<PullRequest> {
  const answer = await http.request<GhPull>({
    op: "getPullRequest",
    method: "GET",
    path: pullPath(repo, n),
  });
  if (!answer.ok) return answer;
  const comments = await readComments(http, "getPullRequest", repo, n);
  return comments.ok ? ok(toPullRequest(answer.value.body, comments.value)) : comments;
}

export async function closePullRequest(http: GithubHttp, repo: RepoRef, n: number): F<void> {
  const answer = await http.request<unknown>({
    op: "closePullRequest",
    method: "PATCH",
    path: pullPath(repo, n),
    body: { state: "closed" },
  });
  return answer.ok ? ok(undefined) : answer;
}

/** Fails with conflict unless the pull is open and its head is the expected sha. */
async function mergeGuard(
  http: GithubHttp,
  repo: RepoRef,
  n: number,
  expectedHeadSha: string,
): F<void> {
  const answer = await http.request<GhPull>({
    op: "squashMerge",
    method: "GET",
    path: pullPath(repo, n),
  });
  if (!answer.ok) return answer;
  const pull = toPullRequest(answer.value.body, []);
  if (pull.state !== "open" || pull.headSha !== expectedHeadSha) {
    return err(
      domainError("conflict", "GitHub squashMerge: pull request is not open at the expected head"),
    );
  }
  return ok(undefined);
}

export async function squashMerge(
  http: GithubHttp,
  repo: RepoRef,
  n: number,
  opts: { readonly expectedHeadSha: string; readonly title: string; readonly message: string },
): F<MergeResult> {
  const guard = await mergeGuard(http, repo, n, opts.expectedHeadSha);
  if (!guard.ok) return guard;
  const answer = await http.request<{ readonly sha: string }>({
    op: "squashMerge",
    method: "PUT",
    path: `${pullPath(repo, n)}/merge`,
    body: {
      merge_method: "squash",
      sha: opts.expectedHeadSha,
      commit_title: opts.title,
      commit_message: opts.message,
    },
  });
  return answer.ok ? ok({ sha: answer.value.body.sha }) : answer;
}
