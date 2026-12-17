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
  toItemSummary,
  toRepository,
  GhCommentSchema,
  GhIssueSchema,
  GhRepoSchema,
  type GhComment,
  type GhIssue,
} from "./mapping.ts";
import { repoPath } from "./paths.ts";

type F<T> = Async<T, ForgeErrorCode>;

const SEARCH_PAGE_SIZE = "50";
const SEARCH_LIMIT = 50;

/** The 422 body of a create call; every field is advisory. */
const ValidationErrorSchema = v.optional(
  v.object({
    errors: v.optional(v.array(v.object({ code: v.optional(v.string()) }))),
  }),
);

const issuePath = (repo: RepoRef, n: number): string => `${repoPath(repo)}/issues/${n}`;

export async function listRepositories(
  http: GithubHttp,
  host: string,
): F<readonly ForgeRepository[]> {
  const repos = await http.all(
    {
      op: "listRepositories",
      method: "GET",
      path: "/user/repos",
      query: { sort: "full_name" },
    },
    { atCap: "truncate", schema: v.array(GhRepoSchema) },
  );
  return repos.ok ? ok(repos.value.map((r) => toRepository(host, r))) : repos;
}

export async function listOpenIssues(
  http: GithubHttp,
  repo: RepoRef,
): F<readonly ForgeIssueSummary[]> {
  const items = await http.all(
    {
      op: "listOpenIssues",
      method: "GET",
      path: `${repoPath(repo)}/issues`,
      query: { state: "open" },
    },
    { atCap: "truncate", schema: v.array(GhIssueSchema) },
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
  const answer = await http.request(
    {
      op: "searchIssues",
      method: "GET",
      path: "/search/issues",
      query: {
        q: `${text} repo:${repo.owner}/${repo.name} is:issue`,
        per_page: SEARCH_PAGE_SIZE,
      },
    },
    v.object({ items: v.array(GhIssueSchema) }),
  );
  if (!answer.ok) return answer;
  return ok(answer.value.body.items.filter((i) => !isPullRequestItem(i)).map(toIssueSummary));
}

/** Open issues and pull requests, the same pages as `listOpenIssues`. */
export async function listOpenItems(
  http: GithubHttp,
  repo: RepoRef,
): F<readonly ForgeItemSummary[]> {
  const items = await http.all(
    {
      op: "listOpenItems",
      method: "GET",
      path: `${repoPath(repo)}/issues`,
      query: { state: "open" },
    },
    { atCap: "truncate", schema: v.array(GhIssueSchema) },
  );
  return items.ok ? ok(items.value.map(toItemSummary)) : items;
}

/** One search per kind (GitHub refuses a search without `is:`), merged by number, at most 50. */
export async function searchItems(
  http: GithubHttp,
  repo: RepoRef,
  text: string,
): F<readonly ForgeItemSummary[]> {
  const hits: ForgeItemSummary[] = [];
  for (const kind of ["is:issue", "is:pull-request"] as const) {
    const answer = await http.request(
      {
        op: "searchItems",
        method: "GET",
        path: "/search/issues",
        query: {
          q: `${text} repo:${repo.owner}/${repo.name} ${kind}`,
          per_page: SEARCH_PAGE_SIZE,
        },
      },
      v.object({ items: v.array(GhIssueSchema) }),
    );
    if (!answer.ok) return answer;
    hits.push(...answer.value.body.items.map(toItemSummary));
  }
  return ok(uniqueByNumber(hits).slice(0, SEARCH_LIMIT));
}

function uniqueByNumber(items: readonly ForgeItemSummary[]): ForgeItemSummary[] {
  const seen = new Set<number>();
  return items.filter((item) => {
    if (seen.has(item.number)) return false;
    seen.add(item.number);
    return true;
  });
}

/** Reads one issue; a pull request is `not-found` (the issues API also serves them). */
async function readIssue(http: GithubHttp, op: string, repo: RepoRef, n: number): F<GhIssue> {
  const answer = await http.request({ op, method: "GET", path: issuePath(repo, n) }, GhIssueSchema);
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
  return http.all(
    { op, method: "GET", path: `${issuePath(repo, n)}/comments` },
    { atCap: "fail", schema: v.array(GhCommentSchema) },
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
  const answer = await http.request(
    {
      op: "createIssue",
      method: "POST",
      path: `${repoPath(repo)}/issues`,
      body: { title: issue.title, body: withMarker(marker, issue.body), labels: issue.labels },
    },
    GhIssueSchema,
  );
  return answer.ok ? ok(toIssue(answer.value.body, [])) : answer;
}

export async function ensureLabel(http: GithubHttp, repo: RepoRef, label: ForgeLabel): F<void> {
  const answer = await http.request(
    {
      op: "ensureLabel",
      method: "POST",
      path: `${repoPath(repo)}/labels`,
      body: {
        name: label.name,
        color: label.color.replace(/^#/, ""),
        description: label.description,
      },
    },
    v.unknown(),
    { statuses: [422], schema: ValidationErrorSchema },
  );
  if (!answer.ok) return answer;
  if (answer.value.kind !== "expected") return ok(undefined);
  const exists = answer.value.body?.errors?.some((e) => e.code === "already_exists") === true;
  return exists ? ok(undefined) : err(domainError("invalid", "GitHub ensureLabel answered 422"));
}

export async function addLabels(
  http: GithubHttp,
  repo: RepoRef,
  n: number,
  labels: readonly string[],
): F<void> {
  const answer = await http.request(
    {
      op: "addLabels",
      method: "POST",
      path: `${issuePath(repo, n)}/labels`,
      body: { labels },
    },
    v.unknown(),
  );
  return answer.ok ? ok(undefined) : answer;
}

export async function removeLabel(
  http: GithubHttp,
  repo: RepoRef,
  n: number,
  label: string,
): F<void> {
  const answer = await http.request(
    {
      op: "removeLabel",
      method: "DELETE",
      path: `${issuePath(repo, n)}/labels/${encodeURIComponent(label)}`,
    },
    v.unknown(),
    { statuses: [404], schema: v.unknown() },
  );
  if (!answer.ok) return answer;
  if (answer.value.kind !== "expected") return ok(undefined);
  // 404 means the label is absent, or the issue is: only the issue read tells.
  const issue = await http.request(
    { op: "removeLabel", method: "GET", path: issuePath(repo, n) },
    v.unknown(),
  );
  return issue.ok ? ok(undefined) : issue;
}

export async function comment(
  http: GithubHttp,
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
    GhCommentSchema,
  );
  return answer.ok ? ok(toComment(answer.value.body)) : answer;
}

export async function closeIssue(http: GithubHttp, repo: RepoRef, n: number): F<void> {
  const issue = await readIssue(http, "closeIssue", repo, n);
  if (!issue.ok) return issue;
  const answer = await http.request(
    {
      op: "closeIssue",
      method: "PATCH",
      path: issuePath(repo, n),
      body: { state: "closed", state_reason: "completed" },
    },
    v.unknown(),
  );
  return answer.ok ? ok(undefined) : answer;
}
