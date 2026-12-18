import * as v from "valibot";
import {
  domainError,
  err,
  ok,
  withMarker,
  type Async,
  type ForgeComment,
  type ForgeErrorCode,
  type ForgeIssue,
  type ForgeIssueSummary,
  type ForgeItemSummary,
  type ForgeRepository,
  type NewIssue,
  type RepoRef,
} from "@livespec/contracts";
import type { GiteaHttp } from "./http.ts";
import { resolveLabels } from "./labels.ts";
import {
  isPullRequestItem,
  toComment,
  toIssue,
  toIssueSummary,
  toItemSummary,
  toRepository,
  GtCommentSchema,
  GtIssueSchema,
  GtRepoSchema,
  type GtComment,
  type GtIssue,
} from "./mapping.ts";
import { repoPath } from "./paths.ts";

type F<T> = Async<T, ForgeErrorCode>;

export const issuePath = (repo: RepoRef, n: number): string => `${repoPath(repo)}/issues/${n}`;

export async function listRepositories(
  http: GiteaHttp,
  host: string,
): F<readonly ForgeRepository[]> {
  const repos = await http.all(
    { op: "listRepositories", method: "GET", path: "/user/repos" },
    { atCap: "truncate", schema: v.array(GtRepoSchema) },
  );
  return repos.ok ? ok(repos.value.map((r) => toRepository(host, r))) : repos;
}

export async function listOpenIssues(
  http: GiteaHttp,
  repo: RepoRef,
): F<readonly ForgeIssueSummary[]> {
  const items = await http.all(
    {
      op: "listOpenIssues",
      method: "GET",
      path: `${repoPath(repo)}/issues`,
      query: { state: "open", type: "issues" },
    },
    { atCap: "truncate", schema: v.array(GtIssueSchema) },
  );
  return items.ok
    ? ok(items.value.filter((i) => !isPullRequestItem(i)).map(toIssueSummary))
    : items;
}

export async function searchIssues(
  http: GiteaHttp,
  repo: RepoRef,
  text: string,
): F<readonly ForgeIssueSummary[]> {
  const answer = await http.request(
    {
      op: "searchIssues",
      method: "GET",
      path: `${repoPath(repo)}/issues`,
      query: { state: "all", type: "issues", q: text, limit: "50" },
    },
    v.array(GtIssueSchema),
  );
  if (!answer.ok) return answer;
  return ok(answer.value.body.filter((i) => !isPullRequestItem(i)).map(toIssueSummary));
}

/** Open issues and pull requests, the same pages as `listOpenIssues`, without the `type` filter. */
export async function listOpenItems(
  http: GiteaHttp,
  repo: RepoRef,
): F<readonly ForgeItemSummary[]> {
  const items = await http.all(
    {
      op: "listOpenItems",
      method: "GET",
      path: `${repoPath(repo)}/issues`,
      query: { state: "open" },
    },
    { atCap: "truncate", schema: v.array(GtIssueSchema) },
  );
  return items.ok ? ok(items.value.map(toItemSummary)) : items;
}

/** One request for open and closed issues and pull requests, at most 50 hits. */
export async function searchItems(
  http: GiteaHttp,
  repo: RepoRef,
  text: string,
): F<readonly ForgeItemSummary[]> {
  const answer = await http.request(
    {
      op: "searchItems",
      method: "GET",
      path: `${repoPath(repo)}/issues`,
      query: { state: "all", q: text, limit: "50" },
    },
    v.array(GtIssueSchema),
  );
  return answer.ok ? ok(answer.value.body.map(toItemSummary)) : answer;
}

/** Reads one issue; a pull request is `not-found` (the issues API also serves them). */
export async function readIssue(http: GiteaHttp, op: string, repo: RepoRef, n: number): F<GtIssue> {
  const answer = await http.request({ op, method: "GET", path: issuePath(repo, n) }, GtIssueSchema);
  if (!answer.ok) return answer;
  if (isPullRequestItem(answer.value.body)) {
    return err(domainError("not-found", `Gitea ${op}: #${n} is a pull request`));
  }
  return ok(answer.value.body);
}

export function readComments(
  http: GiteaHttp,
  op: string,
  repo: RepoRef,
  n: number,
): F<readonly GtComment[]> {
  return http
    .request(
      { op, method: "GET", path: `${issuePath(repo, n)}/comments` },
      v.array(GtCommentSchema),
    )
    .then((a) => (a.ok ? ok(a.value.body) : a));
}

export async function getIssue(http: GiteaHttp, repo: RepoRef, n: number): F<ForgeIssue> {
  const issue = await readIssue(http, "getIssue", repo, n);
  if (!issue.ok) return issue;
  const comments = await readComments(http, "getIssue", repo, n);
  return comments.ok ? ok(toIssue(issue.value, comments.value)) : comments;
}

export async function createIssue(
  http: GiteaHttp,
  marker: string,
  repo: RepoRef,
  issue: NewIssue,
): F<ForgeIssue> {
  const body: Record<string, unknown> = {
    title: issue.title,
    body: withMarker(marker, issue.body),
  };
  if (issue.labels !== undefined && issue.labels.length > 0) {
    const ids = await resolveLabels(http, "createIssue", repo, issue.labels);
    if (!ids.ok) return ids;
    body["labels"] = ids.value;
  }
  const answer = await http.request(
    { op: "createIssue", method: "POST", path: `${repoPath(repo)}/issues`, body },
    GtIssueSchema,
  );
  return answer.ok ? ok(toIssue(answer.value.body, [])) : answer;
}

export async function addLabels(
  http: GiteaHttp,
  repo: RepoRef,
  n: number,
  labels: readonly string[],
): F<void> {
  const ids = await resolveLabels(http, "addLabels", repo, labels);
  if (!ids.ok) return ids;
  const answer = await http.request(
    {
      op: "addLabels",
      method: "POST",
      path: `${issuePath(repo, n)}/labels`,
      body: { labels: ids.value },
    },
    v.unknown(),
  );
  return answer.ok ? ok(undefined) : answer;
}

export async function removeLabel(
  http: GiteaHttp,
  repo: RepoRef,
  n: number,
  label: string,
): F<void> {
  const issue = await http.request(
    { op: "removeLabel", method: "GET", path: issuePath(repo, n) },
    GtIssueSchema,
  );
  if (!issue.ok) return issue;
  const ids = issue.value.body.labels.filter((l) => l.name === label).map((l) => l.id);
  if (ids.length === 0) return ok(undefined);
  const answer = await http.request(
    {
      op: "removeLabel",
      method: "DELETE",
      path: `${issuePath(repo, n)}/labels/${encodeURIComponent(String(Math.min(...ids)))}`,
    },
    v.unknown(),
  );
  return answer.ok ? ok(undefined) : answer;
}

export async function comment(
  http: GiteaHttp,
  marker: string,
  repo: RepoRef,
  n: number,
  body: string,
): F<ForgeComment> {
  const answer = await http.request(
    {
      op: "comment",
      method: "POST",
      path: `${issuePath(repo, n)}/comments`,
      body: { body: withMarker(marker, body) },
    },
    GtCommentSchema,
  );
  return answer.ok ? ok(toComment(answer.value.body)) : answer;
}

export async function closeIssue(http: GiteaHttp, repo: RepoRef, n: number): F<void> {
  const issue = await readIssue(http, "closeIssue", repo, n);
  if (!issue.ok) return issue;
  const answer = await http.request(
    { op: "closeIssue", method: "PATCH", path: issuePath(repo, n), body: { state: "closed" } },
    v.unknown(),
  );
  return answer.ok ? ok(undefined) : answer;
}
