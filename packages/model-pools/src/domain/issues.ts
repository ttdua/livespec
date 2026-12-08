import { domainError, err, ok, type DomainError, type Result } from "@livespec/contracts";

export type PoolIssue = Readonly<{ path: string; message: string }>;

export type InvalidAgent = DomainError<"invalid-agent"> & {
  readonly details: { readonly issues: readonly PoolIssue[] };
};

export type InvalidModel = DomainError<"invalid-model"> & {
  readonly details: { readonly issues: readonly PoolIssue[] };
};

function withIssues<C extends string>(code: C, label: string, issues: readonly PoolIssue[]) {
  const summary = issues.map((i) => `${i.path}: ${i.message}`).join("; ");
  return domainError(code, `${label}: ${summary}`, { issues });
}

export function invalidAgent(issues: readonly PoolIssue[]): InvalidAgent {
  return withIssues("invalid-agent", "invalid agent", issues) as InvalidAgent;
}

export function invalidModel(issues: readonly PoolIssue[]): InvalidModel {
  return withIssues("invalid-model", "invalid model", issues) as InvalidModel;
}

export class IssueCollector {
  readonly issues: PoolIssue[] = [];

  at(path: string, message: string): void {
    this.issues.push({ path, message });
  }

  /** Returns `value` when nothing was reported, otherwise the error built from the issues. */
  finish<T, E>(value: T, fail: (issues: readonly PoolIssue[]) => E): Result<T, E> {
    return this.issues.length === 0 ? ok(value) : err(fail(this.issues));
  }
}
