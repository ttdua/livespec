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

export const GtRepoSchema = v.object({
  owner: v.object({ login: v.string() }),
  name: v.string(),
  default_branch: v.string(),
  private: v.boolean(),
  has_issues: v.optional(v.boolean()),
  permissions: v.optional(
    v.object({
      push: v.boolean(),
      admin: v.optional(v.boolean()),
      pull: v.optional(v.boolean()),
    }),
  ),
});
export type GtRepo = v.InferOutput<typeof GtRepoSchema>;

export const GtCommentSchema = v.object({
  id: v.number(),
  user: v.nullable(v.object({ login: v.string() })),
  body: v.nullable(v.string()),
  created_at: v.string(),
});
export type GtComment = v.InferOutput<typeof GtCommentSchema>;

/** An issue as the API answers it: labels carry their ids. */
export const GtIssueSchema = v.object({
  number: v.number(),
  title: v.string(),
  body: v.nullable(v.string()),
  state: v.string(),
  labels: v.array(v.object({ id: v.number(), name: v.string() })),
  html_url: v.string(),
  pull_request: v.optional(v.unknown()),
});
export type GtIssue = v.InferOutput<typeof GtIssueSchema>;

const GtPullRepoSchema = v.object({ id: v.number() });

export const GtPullSchema = v.object({
  number: v.number(),
  title: v.string(),
  body: v.nullable(v.string()),
  state: v.string(),
  merged: v.boolean(),
  head: v.object({
    label: v.string(),
    ref: v.string(),
    sha: v.string(),
    repo: v.nullable(GtPullRepoSchema),
  }),
  base: v.object({ ref: v.string(), repo: GtPullRepoSchema }),
  html_url: v.string(),
  merge_commit_sha: v.optional(v.nullable(v.string())),
});
export type GtPull = v.InferOutput<typeof GtPullSchema>;

/** The refs whose names start with the requested one. */
export const GtRefsSchema = v.array(
  v.object({
    ref: v.string(),
    object: v.object({ sha: v.pipe(v.string(), v.nonEmpty()) }),
  }),
);

export const GtStatusSchema = v.object({
  context: v.string(),
  status: v.string(),
  target_url: v.nullable(v.string()),
});
export type GtStatus = v.InferOutput<typeof GtStatusSchema>;

export function toRepository(host: string, json: GtRepo): ForgeRepository {
  return {
    repo: { host, owner: json.owner.login, name: json.name },
    defaultBranch: json.default_branch,
    private: json.private,
    permissions: {
      push: json.permissions?.push ?? false,
      issues:
        json.has_issues === true &&
        (json.permissions?.push === true || json.permissions?.admin === true),
    },
  };
}

/** The fields an issue summary and an item summary share. */
const summaryBase = (json: GtIssue) =>
  ({ number: json.number, title: json.title, url: json.html_url }) as const;

export function toIssueSummary(json: GtIssue): ForgeIssueSummary {
  return {
    ...summaryBase(json),
    state: json.state === "open" ? "open" : "closed",
    labels: json.labels.map((l) => l.name),
  };
}

/** A list or search hit; a non-null `pull_request` makes it a pull request, `merged` its merged state. */
export function toItemSummary(json: GtIssue): ForgeItemSummary {
  const pr = isPullRequestItem(json);
  const merged = pr && mergedFlag(json.pull_request);
  return {
    ...summaryBase(json),
    kind: pr ? "pull-request" : "issue",
    state: merged ? "merged" : json.state === "open" ? "open" : "closed",
  };
}

function mergedFlag(pull: unknown): boolean {
  return typeof pull === "object" && pull !== null && "merged" in pull && pull.merged === true;
}

export function toIssue(json: GtIssue, comments: readonly GtComment[]): ForgeIssue {
  return { ...toIssueSummary(json), body: json.body ?? "", comments: comments.map(toComment) };
}

export function toComment(json: GtComment): ForgeComment {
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

/** The branch a pull request comes from, and the mark of a fork. */
export function toHeadBranch({ head, base }: GtPull): Pick<PullRequest, "head" | "fromFork"> {
  return {
    head: head.label === "" ? head.ref : head.label,
    ...(head.repo?.id === base.repo.id ? {} : { fromFork: true }),
  };
}

/**
 * `headSha` is the head of the pull request; `json.head.sha` is that of its branch now, which can
 * be another one once it is merged.
 */
export function toPullRequest(
  json: GtPull,
  headSha: string,
  comments: readonly GtComment[],
): PullRequest {
  const state = json.merged ? "merged" : json.state === "open" ? "open" : "closed";
  const pull: PullRequest = {
    number: json.number,
    title: json.title,
    body: json.body ?? "",
    ...toHeadBranch(json),
    base: json.base.ref,
    headSha,
    state,
    comments: comments.map(toComment),
    url: json.html_url,
  };
  const sha = json.merge_commit_sha;
  return state === "merged" && typeof sha === "string" && sha !== ""
    ? { ...pull, mergeSha: sha }
    : pull;
}

const PASSING = new Set(["success", "skipped"]);

export function toCheckRun(status: GtStatus): CheckRun {
  const state =
    status.status === "pending" ? "pending" : PASSING.has(status.status) ? "success" : "failure";
  const run: CheckRun = { name: status.context, state };
  return status.target_url !== null && status.target_url !== ""
    ? { ...run, url: status.target_url }
    : run;
}
