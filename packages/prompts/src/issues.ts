import {
  PHASE_KINDS,
  SESSION_ROLES,
  err,
  ok,
  type DomainError,
  type PhaseKind,
  type Result,
  type SessionRole,
} from "@livespec/contracts";

export type PromptIssue = Readonly<{ path: string; message: string }>;

export type InvalidPromptRequest = DomainError<"invalid-prompt-request"> & {
  details: { issues: readonly PromptIssue[] };
};

export type IssueCollector = {
  check(cond: boolean, path: string, message: string): void;
  finish<T>(value: T): Result<T, InvalidPromptRequest>;
};

export function issueCollector(): IssueCollector {
  const issues: PromptIssue[] = [];
  return {
    check(cond, path, message) {
      if (!cond) issues.push({ path, message });
    },
    finish(value) {
      if (issues.length === 0) return ok(value);
      return err({
        code: "invalid-prompt-request",
        message: "invalid prompt request",
        details: { issues: [...issues] },
      });
    },
  };
}

export const isSessionRole = (s: string): s is SessionRole => SESSION_ROLES.some((r) => r === s);

export const isPhaseKind = (s: string): s is PhaseKind => PHASE_KINDS.some((k) => k === s);

export const isAbsolutePath = (p: string): boolean => p.startsWith("/");

export const isPackRepo = (s: string): boolean => /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(s);

export const isSingleLine = (s: string): boolean => !/[\r\n]/.test(s);
