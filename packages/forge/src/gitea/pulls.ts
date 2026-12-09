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
import { toPullRequest, type GtPull } from "./mapping.ts";
import { repoPath } from "./paths.ts";

type F<T> = Async<T, ForgeErrorCode>;

type GtPullWithMerge = GtPull & { readonly merge_commit_sha?: string | null };

export const pullPath = (repo: RepoRef, n: number): string => `${repoPath(repo)}/pulls/${n}`;

export async function createPullRequest(
  http: GiteaHttp,
  marker: string,
  repo: RepoRef,
  pr: NewPullRequest,
): F<PullRequest> {
  const answer = await http.request<GtPull>({
    op: "createPullRequest",
    method: "POST",
    path: `${repoPath(repo)}/pulls`,
    body: { head: pr.head, base: pr.base, title: pr.title, body: withMarker(marker, pr.body) },
  });
  return answer.ok ? ok(toPullRequest(answer.value.body, [])) : answer;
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
  const answer = await http.request<GtPull>({
    op: "updatePullRequest",
    method: "PATCH",
    path: pullPath(repo, n),
    body,
  });
  if (!answer.ok) return answer;
  const comments = await readComments(http, "updatePullRequest", repo, n);
  return comments.ok ? ok(toPullRequest(answer.value.body, comments.value)) : comments;
}

export async function getPullRequest(http: GiteaHttp, repo: RepoRef, n: number): F<PullRequest> {
  const answer = await http.request<GtPull>({
    op: "getPullRequest",
    method: "GET",
    path: pullPath(repo, n),
  });
  if (!answer.ok) return answer;
  const comments = await readComments(http, "getPullRequest", repo, n);
  return comments.ok ? ok(toPullRequest(answer.value.body, comments.value)) : comments;
}

export async function closePullRequest(http: GiteaHttp, repo: RepoRef, n: number): F<void> {
  const answer = await http.request<unknown>({
    op: "closePullRequest",
    method: "PATCH",
    path: pullPath(repo, n),
    body: { state: "closed" },
  });
  return answer.ok ? ok(undefined) : answer;
}

const readPull = (http: GiteaHttp, repo: RepoRef, n: number) =>
  http.request<GtPullWithMerge>({ op: "squashMerge", method: "GET", path: pullPath(repo, n) });

export async function squashMerge(
  http: GiteaHttp,
  repo: RepoRef,
  n: number,
  opts: { readonly expectedHeadSha: string; readonly title: string; readonly message: string },
): F<MergeResult> {
  const before = await readPull(http, repo, n);
  if (!before.ok) return before;
  const pull = toPullRequest(before.value.body, []);
  if (pull.state !== "open" || pull.headSha !== opts.expectedHeadSha) {
    return err(
      domainError("conflict", "Gitea squashMerge: pull request is not open at the expected head"),
    );
  }
  const merged = await http.request<unknown>({
    op: "squashMerge",
    method: "POST",
    path: `${pullPath(repo, n)}/merge`,
    body: {
      do: "squash",
      head_commit_id: opts.expectedHeadSha,
      merge_title_field: opts.title,
      merge_message_field: opts.message,
    },
  });
  if (!merged.ok) return merged;
  const after = await readPull(http, repo, n);
  if (!after.ok) return after;
  const sha = after.value.body.merge_commit_sha;
  if (typeof sha !== "string" || sha === "") {
    return err(domainError("unavailable", "Gitea squashMerge: the merge commit is not readable"));
  }
  return ok({ sha });
}
