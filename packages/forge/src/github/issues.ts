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
  type ForgeLabel,
  type ForgeRepository,
  type NewIssue,
  type RepoRef,
} from "@livespec/contracts";
import type { GithubHttp } from "./http.ts";
import {
  isPullRequestItem,
  toComment,
  toIssue,
  toIssueSummary,
  toRepository,
  type GhComment,
  type GhIssue,
  type GhRepo,
} from "./mapping.ts";
import { repoPath } from "./paths.ts";

type F<T> = Async<T, ForgeErrorCode>;

const SEARCH_PAGE_SIZE = "50";

const issuePath = (repo: RepoRef, n: number): string => `${repoPath(repo)}/issues/${n}`;

export async function listRepositories(
  http: GithubHttp,
  host: string,
): F<readonly ForgeRepository[]> {
  const repos = await http.all<GhRepo>(
    {
      op: "listRepositories",
      method: "GET",
      path: "/user/repos",
      query: { sort: "full_name" },
    },
    { atCap: "truncate" },
  );
  return repos.ok ? ok(repos.value.map((r) => toRepository(host, r))) : repos;
}

export async function listOpenIssues(
  http: GithubHttp,
  repo: RepoRef,
): F<readonly ForgeIssueSummary[]> {
  const items = await http.all<GhIssue>(
    {
      op: "listOpenIssues",
      method: "GET",
      path: `${repoPath(repo)}/issues`,
      query: { state: "open" },
    },
    { atCap: "truncate" },
  );
  return items.ok
    ? ok(items.value.filter((i) => !isPullRequestItem(i)).map(toIssueSummary))
    : items;
}

export async function searchIssues(
  http: GithubHttp,
  repo: RepoRef,
  text: string,
): F<readonly ForgeIssueSummary[]> {
  const answer = await http.request<{ readonly items: readonly GhIssue[] }>({
    op: "searchIssues",
    method: "GET",
    path: "/search/issues",
    query: {
      q: `${text} repo:${repo.owner}/${repo.name} is:issue`,
      per_page: SEARCH_PAGE_SIZE,
    },
  });
  if (!answer.ok) return answer;
  return ok(answer.value.body.items.filter((i) => !isPullRequestItem(i)).map(toIssueSummary));
}

/** Reads one issue; a pull request is `not-found` (the issues API also serves them). */
async function readIssue(http: GithubHttp, op: string, repo: RepoRef, n: number): F<GhIssue> {
  const answer = await http.request<GhIssue>({ op, method: "GET", path: issuePath(repo, n) });
  if (!answer.ok) return answer;
  if (isPullRequestItem(answer.value.body)) {
    return err(domainError("not-found", `GitHub ${op}: #${n} is a pull request`));
  }
  return ok(answer.value.body);
}

export function readComments(
  http: GithubHttp,
  op: string,
  repo: RepoRef,
  n: number,
): F<readonly GhComment[]> {
  return http.all<GhComment>(
    { op, method: "GET", path: `${issuePath(repo, n)}/comments` },
    { atCap: "fail" },
  );
}

export async function getIssue(http: GithubHttp, repo: RepoRef, n: number): F<ForgeIssue> {
  const issue = await readIssue(http, "getIssue", repo, n);
  if (!issue.ok) return issue;
  const comments = await readComments(http, "getIssue", repo, n);
  return comments.ok ? ok(toIssue(issue.value, comments.value)) : comments;
}

export async function createIssue(
  http: GithubHttp,
  marker: string,
  repo: RepoRef,
  issue: NewIssue,
): F<ForgeIssue> {
  const answer = await http.request<GhIssue>({
    op: "createIssue",
    method: "POST",
    path: `${repoPath(repo)}/issues`,
    body: { title: issue.title, body: withMarker(marker, issue.body), labels: issue.labels },
  });
  return answer.ok ? ok(toIssue(answer.value.body, [])) : answer;
}

export async function ensureLabel(http: GithubHttp, repo: RepoRef, label: ForgeLabel): F<void> {
  const answer = await http.request<{
    readonly errors?: readonly { readonly code?: string }[];
  }>({
    op: "ensureLabel",
    method: "POST",
    path: `${repoPath(repo)}/labels`,
    body: {
      name: label.name,
      color: label.color.replace(/^#/, ""),
      description: label.description,
    },
    expect: [422],
  });
  if (!answer.ok) return answer;
  if (answer.value.status !== 422) return ok(undefined);
  const exists = answer.value.body?.errors?.some((e) => e.code === "already_exists") === true;
  return exists ? ok(undefined) : err(domainError("invalid", "GitHub ensureLabel answered 422"));
}

export async function addLabels(
  http: GithubHttp,
  repo: RepoRef,
  n: number,
  labels: readonly string[],
): F<void> {
  const answer = await http.request<unknown>({
    op: "addLabels",
    method: "POST",
    path: `${issuePath(repo, n)}/labels`,
    body: { labels },
  });
  return answer.ok ? ok(undefined) : answer;
}

export async function removeLabel(
  http: GithubHttp,
  repo: RepoRef,
  n: number,
  label: string,
): F<void> {
  const answer = await http.request<unknown>({
    op: "removeLabel",
    method: "DELETE",
    path: `${issuePath(repo, n)}/labels/${encodeURIComponent(label)}`,
    expect: [404],
  });
  if (!answer.ok) return answer;
  if (answer.value.status !== 404) return ok(undefined);
  // 404 means the label is absent, or the issue is: only the issue read tells.
  const issue = await http.request<unknown>({
    op: "removeLabel",
    method: "GET",
    path: issuePath(repo, n),
  });
  return issue.ok ? ok(undefined) : issue;
}

export async function comment(
  http: GithubHttp,
  marker: string,
  repo: RepoRef,
  n: number,
  body: string,
): F<ForgeComment> {
  const answer = await http.request<GhComment>({
    op: "comment",
    method: "POST",
    path: `${issuePath(repo, n)}/comments`,
    body: { body: withMarker(marker, body) },
  });
  return answer.ok ? ok(toComment(answer.value.body)) : answer;
}

export async function closeIssue(http: GithubHttp, repo: RepoRef, n: number): F<void> {
  const issue = await readIssue(http, "closeIssue", repo, n);
  if (!issue.ok) return issue;
  const answer = await http.request<unknown>({
    op: "closeIssue",
    method: "PATCH",
    path: issuePath(repo, n),
    body: { state: "closed", state_reason: "completed" },
  });
  return answer.ok ? ok(undefined) : answer;
}
