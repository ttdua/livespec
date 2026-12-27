/**
 * The preflight failures of the last submit that have been corrected since; `failing` are those of
 * what the form holds now. It only grows until the next submit, so an edit never brings an issue
 * up, and a refusal by the server, which was not `submitted`, is never among them.
 */
export const correctedIssues = (
  corrected: ReadonlySet<string>,
  submitted: readonly string[],
  failing: readonly string[],
): ReadonlySet<string> =>
  new Set([...corrected, ...submitted.filter((message) => !failing.includes(message))]);
