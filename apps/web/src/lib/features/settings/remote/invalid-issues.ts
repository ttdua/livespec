import { invalid } from "@sveltejs/kit";
import type { FormIssue } from "../domain/messages.ts";

/** Refuses a form with `issues`: a field issue keeps its path, a form-level one is a message. */
export function invalidIssues(issues: readonly FormIssue[]): never {
  invalid(
    ...issues.map(({ path, message }) =>
      path.length === 0 ? message : { message, path: [...path] },
    ),
  );
}
