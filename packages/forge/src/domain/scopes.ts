export type GithubScope = "repo" | "read:org" | "workflow";
export type GiteaScope = "write:repository" | "write:issue" | "read:user" | "read:organization";

export const REQUIRED_GITHUB_SCOPES: readonly GithubScope[] = ["repo", "read:org"];
export const GITEA_SCOPES = [
  "write:repository",
  "write:issue",
  "read:user",
  "read:organization",
] as const satisfies readonly GiteaScope[];

/** Splits an `X-OAuth-Scopes` value on `,`, trims and drops empties. */
export function parseScopeHeader(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");
}

// `write:org` and `admin:org` include `read:org`.
const IMPLIED_BY: Readonly<Partial<Record<GithubScope, readonly string[]>>> = {
  "read:org": ["write:org", "admin:org"],
};

/** Missing scopes in required order; `workflow` is required only when asked. */
export function missingGithubScopes(granted: readonly string[], workflow: boolean): GithubScope[] {
  const required = workflow
    ? [...REQUIRED_GITHUB_SCOPES, "workflow" as const]
    : REQUIRED_GITHUB_SCOPES;
  return required.filter(
    (scope) =>
      !granted.includes(scope) && !(IMPLIED_BY[scope] ?? []).some((s) => granted.includes(s)),
  );
}
