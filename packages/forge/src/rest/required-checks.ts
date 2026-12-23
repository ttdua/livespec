import {
  ok,
  type Async,
  type CheckRun,
  type DomainError,
  type ForgeErrorCode,
  type Result,
} from "@livespec/contracts";

/** One check the forge requires: the name it is listed under and the check names that satisfy it. */
export type RequiredName = Readonly<{ name: string; matches: (check: string) => boolean }>;

/**
 * A read of required checks the connection is not shown (`unauthorized` or `not-found`) answers
 * `hidden`; every other failure stays.
 */
export function shownOr<T, H>(
  read: Result<T, DomainError<ForgeErrorCode>>,
  hidden: H,
): Awaited<Async<T | H, ForgeErrorCode>> {
  if (read.ok) return read;
  const { code } = read.error;
  return code === "unauthorized" || code === "not-found" ? ok(hidden) : read;
}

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
