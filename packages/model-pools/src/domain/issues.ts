import { err, ok, type DomainError, type Result } from "@livespec/contracts";

export type PoolIssue = Readonly<{ path: string; message: string }>;

export type InvalidAgent = DomainError<"invalid-agent"> & {
  readonly details: { readonly issues: readonly PoolIssue[] };
};

export type InvalidModel = DomainError<"invalid-model"> & {
  readonly details: { readonly issues: readonly PoolIssue[] };
};

function summarize(issues: readonly PoolIssue[]): string {
  return issues.map((i) => `${i.path}: ${i.message}`).join("; ");
}

export function invalidAgent(issues: readonly PoolIssue[]): InvalidAgent {
  return {
    code: "invalid-agent",
    message: `invalid agent: ${summarize(issues)}`,
    details: { issues },
  };
}

export function invalidModel(issues: readonly PoolIssue[]): InvalidModel {
  return {
    code: "invalid-model",
    message: `invalid model: ${summarize(issues)}`,
    details: { issues },
  };
}

export class IssueCollector {
  readonly issues: PoolIssue[] = [];

  at(path: string, message: string): void {
    this.issues.push({ path, message });
  }

  /**
   * Runs `build` only when nothing was reported, so it may rely on validated input;
   * otherwise returns the error built from the issues.
   */
  finish<T, E>(build: () => T, fail: (issues: readonly PoolIssue[]) => E): Result<T, E> {
    return this.issues.length === 0 ? ok(build()) : err(fail(this.issues));
  }
}

export type InvalidProvider = DomainError<"invalid-provider"> & {
  readonly details: { readonly issues: readonly PoolIssue[] };
};

export function invalidProvider(issues: readonly PoolIssue[]): InvalidProvider {
  return {
    code: "invalid-provider",
    message: `invalid provider: ${summarize(issues)}`,
    details: { issues },
  };
}
