/** A form issue as the field accessors report it; `path` is `[]` for a form-level issue. */
export type FormFieldIssue = {
  readonly message: string;
  readonly path: readonly (string | number)[];
};

/** Issues on the field `name` or below it (`headers.X` belongs to `headers`). */
export function issuesFor(
  issues: readonly FormFieldIssue[] | undefined,
  name: string,
): readonly FormFieldIssue[] {
  return (issues ?? []).filter((issue) => issue.path[0] === name);
}

/** Form-level issues, shown above the form. */
export function rootIssues(
  issues: readonly FormFieldIssue[] | undefined,
): readonly FormFieldIssue[] {
  return (issues ?? []).filter((issue) => issue.path.length === 0);
}

/** Issues on the field at `path` or below it, e.g. `["models", 1, "name"]`. */
export const issuesAt = (
  issues: readonly FormFieldIssue[] | undefined,
  path: readonly (string | number)[],
): readonly FormFieldIssue[] =>
  (issues ?? []).filter((issue) => path.every((segment, i) => issue.path[i] === segment));
