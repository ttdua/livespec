import type { CheckRun } from "@livespec/contracts";
import * as v from "valibot";
import type { Expected } from "./retry.ts";

/** One check the forge requires: the name it is listed under and the check names that satisfy it. */
export type RequiredName = Readonly<{ name: string; matches: (check: string) => boolean }>;

/**
 * The answers that say the connection is not shown what a branch requires; a rate limit is none.
 */
export const NOT_SHOWN: Expected<unknown> = {
  statuses: [403, 404],
  schema: v.unknown(),
  limitInMessage: true,
};

/**
 * Marks every check that satisfies a required name. A required name that no check satisfies is
 * appended once as `pending` and required.
 */
export function markRequired(
  checks: readonly CheckRun[],
  required: readonly RequiredName[],
): readonly CheckRun[] {
  const marked = checks.map((check): CheckRun =>
    required.some((r) => r.matches(check.name)) ? { ...check, required: true } : check,
  );
  const unreported = new Map(
    required
      .filter((r) => !checks.some((check) => r.matches(check.name)))
      .map((r): [string, CheckRun] => [r.name, { name: r.name, state: "pending", required: true }]),
  );
  return [...marked, ...unreported.values()];
}
