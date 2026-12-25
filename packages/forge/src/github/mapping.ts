import * as v from "valibot";
import type {
  CheckRun,
  ForgeComment,
  ForgeIssue,
  ForgeIssueSummary,
  ForgeItemSummary,
  ForgeRepository,
  PullRequest,
} from "@livespec/contracts";

export const GhRepoSchema = v.object({
  owner: v.object({ login: v.string() }),
  name: v.string(),
  default_branch: v.string(),
  private: v.boolean(),
  permissions: v.optional(
    v.object({
      push: v.boolean(),
      triage: v.optional(v.boolean()),
      pull: v.optional(v.boolean()),
    }),
  ),
});
export type GhRepo = v.InferOutput<typeof GhRepoSchema>;

export const GhCommentSchema = v.object({
  id: v.number(),
  user: v.nullable(v.object({ login: v.string() })),
  body: v.nullable(v.string()),
  created_at: v.string(),
});
export type GhComment = v.InferOutput<typeof GhCommentSchema>;

export const GhIssueSchema = v.object({
  number: v.number(),
  title: v.string(),
  body: v.nullable(v.string()),
  state: v.string(),
  labels: v.array(v.union([v.string(), v.object({ name: v.string() })])),
  html_url: v.string(),
  pull_request: v.optional(v.unknown()),
});
export type GhIssue = v.InferOutput<typeof GhIssueSchema>;

const GhPullRepoSchema = v.object({ id: v.number() });

export const GhPullSchema = v.object({
  number: v.number(),
  title: v.string(),
  body: v.nullable(v.string()),
  state: v.string(),
  merged_at: v.nullable(v.string()),
  head: v.object({ ref: v.string(), sha: v.string(), repo: v.nullable(GhPullRepoSchema) }),
  base: v.object({ ref: v.string(), repo: GhPullRepoSchema }),
  html_url: v.string(),
  merge_commit_sha: v.optional(v.nullable(v.string())),
});
export type GhPull = v.InferOutput<typeof GhPullSchema>;

export const GhCheckRunSchema = v.object({
  name: v.string(),
  status: v.string(),
  conclusion: v.nullable(v.string()),
  html_url: v.nullable(v.string()),
});
export type GhCheckRun = v.InferOutput<typeof GhCheckRunSchema>;

export const GhStatusSchema = v.object({
  context: v.string(),
  state: v.string(),
  target_url: v.nullable(v.string()),
});
export type GhStatus = v.InferOutput<typeof GhStatusSchema>;

export function toRepository(host: string, json: GhRepo): ForgeRepository {
  return {
    repo: { host, owner: json.owner.login, name: json.name },
    defaultBranch: json.default_branch,
    private: json.private,
    permissions: {
      push: json.permissions?.push ?? false,
      issues: json.permissions?.push === true || json.permissions?.triage === true,
    },
  };
}

/** The fields an issue summary and an item summary share. */
const summaryBase = (json: GhIssue) =>
  ({ number: json.number, title: json.title, url: json.html_url }) as const;

export function toIssueSummary(json: GhIssue): ForgeIssueSummary {
  return {
    ...summaryBase(json),
    state: json.state === "open" ? "open" : "closed",
    labels: json.labels.map((l) => (typeof l === "string" ? l : l.name)),
  };
}

/** A list or search hit; a `pull_request` field makes it a pull request, `merged_at` its merged state. */
export function toItemSummary(json: GhIssue): ForgeItemSummary {
  const pr = isPullRequestItem(json);
  const merged = pr && mergedAt(json.pull_request) !== null;
  return {
    ...summaryBase(json),
    kind: pr ? "pull-request" : "issue",
    state: merged ? "merged" : json.state === "open" ? "open" : "closed",
  };
}

function mergedAt(pull: unknown): string | null {
  if (typeof pull !== "object" || pull === null || !("merged_at" in pull)) return null;
  const value = pull.merged_at;
  return typeof value === "string" && value !== "" ? value : null;
}

export function toIssue(json: GhIssue, comments: readonly GhComment[]): ForgeIssue {
  return { ...toIssueSummary(json), body: json.body ?? "", comments: comments.map(toComment) };
}

export function toComment(json: GhComment): ForgeComment {
  return {
    id: String(json.id),
    author: json.user?.login ?? "",
    body: json.body ?? "",
    createdAt: new Date(json.created_at),
  };
}

export function isPullRequestItem(json: { readonly pull_request?: unknown }): boolean {
  return json.pull_request !== undefined && json.pull_request !== null;
}

export function toPullRequest(json: GhPull, comments: readonly GhComment[]): PullRequest {
  const state =
    json.merged_at !== null && json.merged_at !== ""
      ? "merged"
      : json.state === "open"
        ? "open"
        : "closed";
  const pull: PullRequest = {
    number: json.number,
    title: json.title,
    body: json.body ?? "",
    head: json.head.ref,
    base: json.base.ref,
    headSha: json.head.sha,
    state,
    comments: comments.map(toComment),
    url: json.html_url,
    ...(json.head.repo?.id === json.base.repo.id ? {} : { fromFork: true }),
  };
  const sha = json.merge_commit_sha;
  return state === "merged" && typeof sha === "string" && sha !== ""
    ? { ...pull, mergeSha: sha }
    : pull;
}

const PASSING = new Set(["success", "neutral", "skipped"]);

function withUrl(run: CheckRun, url: string | null): CheckRun {
  return url !== null && url !== "" ? { ...run, url } : run;
}

export function toCheckRuns(
  runs: readonly GhCheckRun[],
  statuses: readonly GhStatus[],
): readonly CheckRun[] {
  const fromRuns = runs.map((r) =>
    withUrl(
      {
        name: r.name,
        state:
          r.status !== "completed"
            ? "pending"
            : PASSING.has(r.conclusion ?? "")
              ? "success"
              : "failure",
      },
      r.html_url,
    ),
  );
  const fromStatuses = statuses.map((s) =>
    withUrl(
      {
        name: s.context,
        state: s.state === "pending" ? "pending" : s.state === "success" ? "success" : "failure",
      },
      s.target_url,
    ),
  );
  return [...fromRuns, ...fromStatuses];
}
