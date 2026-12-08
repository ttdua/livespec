import { formatIssue, type ConfigIssue } from "../errors.ts";
import { FIELDS, fieldPath } from "../fields.ts";
import type { SettingsIssue } from "./types.ts";

/** Maps `config.toml` issues to settings issues: a known field path keeps its field, anything else is form-level. */
export function toSettingsIssues(issues: readonly ConfigIssue[]): SettingsIssue[] {
  return issues.map((issue) => {
    const named = FIELDS.find((f) => f.name !== undefined && fieldPath(f) === issue.path);
    return named?.name !== undefined
      ? { field: named.name, message: issue.message }
      : { message: formatIssue(issue) };
  });
}
