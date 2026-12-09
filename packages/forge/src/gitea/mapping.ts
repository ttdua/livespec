import type {
  CheckRun,
  ForgeComment,
  ForgeIssue,
  ForgeIssueSummary,
  ForgeRepository,
  PullRequest,
} from "@livespec/contracts";

export type GtRepo = {
  readonly owner: { readonly login: string };
  readonly name: string;
  readonly default_branch: string;
  readonly private: boolean;
};
export type GtLabel = { readonly name: string };
export type GtComment = {
  readonly id: number;
  readonly user: { readonly login: string } | null;
  readonly body: string | null;
  readonly created_at: string;
};
export type GtIssue = {
  readonly number: number;
  readonly title: string;
  readonly body: string | null;
  readonly state: string;
  readonly labels: readonly GtLabel[];
  readonly html_url: string;
  readonly pull_request?: unknown;
};
export type GtPull = {
  readonly number: number;
  readonly title: string;
  readonly body: string | null;
  readonly state: string;
  readonly merged: boolean;
  readonly head: { readonly ref: string; readonly sha: string };
  readonly base: { readonly ref: string };
  readonly html_url: string;
};
export type GtStatus = {
  readonly context: string;
  readonly status: string;
  readonly target_url: string | null;
};

export function toRepository(host: string, json: GtRepo): ForgeRepository {
  return {
    repo: { host, owner: json.owner.login, name: json.name },
    defaultBranch: json.default_branch,
    private: json.private,
  };
}

export function toIssueSummary(json: GtIssue): ForgeIssueSummary {
  return {
    number: json.number,
    title: json.title,
    state: json.state === "open" ? "open" : "closed",
    labels: json.labels.map((l) => l.name),
    url: json.html_url,
  };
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

export function toPullRequest(json: GtPull, comments: readonly GtComment[]): PullRequest {
  const state = json.merged ? "merged" : json.state === "open" ? "open" : "closed";
  return {
    number: json.number,
    title: json.title,
    body: json.body ?? "",
    head: json.head.ref,
    base: json.base.ref,
    headSha: json.head.sha,
    state,
    comments: comments.map(toComment),
    url: json.html_url,
  };
}

const PASSING = new Set(["success", "skipped"]);

export function toCheckRun(status: GtStatus): CheckRun {
  const state =
    status.status === "pending" ? "pending" : PASSING.has(status.status) ? "success" : "failure";
  const run: CheckRun = { name: status.context, state };
  return status.target_url ? { ...run, url: status.target_url } : run;
}
