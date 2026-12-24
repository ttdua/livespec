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
