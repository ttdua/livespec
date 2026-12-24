import { invalid } from "@sveltejs/kit";
import type { FormIssue } from "../domain/messages.ts";

/** The path as SvelteKit matches it: a segment of digits addresses an indexed field. */
export const issuePath = (path: readonly string[]): (string | number)[] =>
  path.map((segment) => (/^\d+$/.test(segment) ? Number(segment) : segment));

/** Refuses a form with `issues`: a field issue keeps its path, a form-level one is a message. */
export function invalidIssues(issues: readonly FormIssue[]): never {
  invalid(
    ...issues.map(({ path, message }) =>
      path.length === 0 ? message : { message, path: issuePath(path) },
    ),
  );
}

/**
 * Answers a refused edit, called after the form re-set its query. A form answer with issues carries
 * no refreshed query, so a refusal of a `gone` entry is returned as the form's result, `gone` holding
 * its message: the submission then counts as successful for SvelteKit, and the caller must treat it
 * as not saved. Every other refusal refuses the form as `invalidIssues` does.
 */
export function refuseUnlessGone(issues: readonly FormIssue[]): { readonly gone: string } {
  const removed = issues.find((issue) => issue.gone);
  if (removed === undefined) invalidIssues(issues);
  return { gone: removed.message };
}
