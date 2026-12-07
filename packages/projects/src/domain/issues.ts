import { domainError, err, ok, type DomainError, type Result } from "@livespec/contracts";

export type SettingsIssue = Readonly<{ path: string; message: string }>;

export type InvalidSettings = DomainError<"invalid-settings"> & {
  readonly details: { readonly issues: readonly SettingsIssue[] };
};

export function invalidSettings(issues: readonly SettingsIssue[]): InvalidSettings {
  const summary = issues.map((i) => `${i.path}: ${i.message}`).join("; ");
  return domainError("invalid-settings", `invalid settings: ${summary}`, {
    issues,
  }) as InvalidSettings;
}

export class IssueCollector {
  readonly issues: SettingsIssue[] = [];

  at(path: string, message: string): void {
    this.issues.push({ path, message });
  }

  /** Returns `value` when nothing was reported, otherwise the collected issues. */
  finish<T>(value: T): Result<T, InvalidSettings> {
    return this.issues.length === 0 ? ok(value) : err(invalidSettings(this.issues));
  }
}
