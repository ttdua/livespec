export type ConfigIssue = {
  readonly source: string;
  readonly path: string;
  readonly message: string;
};

export function formatIssue(issue: ConfigIssue): string {
  return issue.path === ""
    ? `${issue.source}: ${issue.message}`
    : `${issue.source}: ${issue.path} ${issue.message}`;
}

export class ConfigError extends Error {
  readonly exitCode = 2;
  readonly issues: readonly ConfigIssue[];

  constructor(issues: readonly ConfigIssue[]) {
    super(issues.map(formatIssue).join("\n"));
    this.name = "ConfigError";
    this.issues = issues;
  }
}
