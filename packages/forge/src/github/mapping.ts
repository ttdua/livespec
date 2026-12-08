import type {
  CheckRun,
  CheckSummary,
  ForgeComment,
  ForgeIssue,
  ForgeIssueSummary,
  ForgeRepository,
  PullRequest,
} from "@livespec/contracts";

export type GhRepo = {
  readonly owner: { readonly login: string };
  readonly name: string;
  readonly default_branch: string;
  readonly private: boolean;
};
export type GhComment = {
  readonly id: number;
  readonly user: { readonly login: string } | null;
  readonly body: string | null;
  readonly created_at: string;
};
export type GhIssue = {
  readonly number: number;
  readonly title: string;
  readonly body: string | null;
  readonly state: string;
  readonly labels: readonly (string | { readonly name: string })[];
  readonly html_url: string;
  readonly pull_request?: unknown;
};
export type GhPull = {
  readonly number: number;
  readonly title: string;
  readonly body: string | null;
  readonly state: string;
  readonly merged_at: string | null;
  readonly head: { readonly ref: string; readonly sha: string };
  readonly base: { readonly ref: string };
  readonly html_url: string;
};
export type GhCheckRun = {
  readonly name: string;
  readonly status: string;
  readonly conclusion: string | null;
  readonly html_url: string | null;
};
export type GhStatus = {
  readonly context: string;
  readonly state: string;
  readonly target_url: string | null;
};

export function toRepository(host: string, json: GhRepo): ForgeRepository {
  return {
    repo: { host, owner: json.owner.login, name: json.name },
    defaultBranch: json.default_branch,
    private: json.private,
  };
}

export function toIssueSummary(json: GhIssue): ForgeIssueSummary {
  return {
    number: json.number,
    title: json.title,
    state: json.state === "open" ? "open" : "closed",
    labels: json.labels.map((l) => (typeof l === "string" ? l : l.name)),
    url: json.html_url,
  };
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
  const state = json.merged_at ? "merged" : json.state === "open" ? "open" : "closed";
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

const PASSING = new Set(["success", "neutral", "skipped"]);

function withUrl(run: CheckRun, url: string | null): CheckRun {
  return url ? { ...run, url } : run;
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

/** `none` without checks, else `failure` > `pending` > `success`. */
export function summarise(checks: readonly CheckRun[]): CheckSummary {
  const state =
    checks.length === 0
      ? "none"
      : checks.some((c) => c.state === "failure")
        ? "failure"
        : checks.some((c) => c.state === "pending")
          ? "pending"
          : "success";
  return { state, checks };
}
