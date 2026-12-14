export const MAX_NAME_LENGTH = 41;
export const NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** The problem with a proposed base name, or undefined when it is acceptable. */
export function baseNameProblem(raw: unknown): string | undefined {
  if (typeof raw !== "string" || !NAME_PATTERN.test(raw)) {
    return "must match ^[a-z0-9]+(-[a-z0-9]+)*$";
  }
  return raw.length > MAX_NAME_LENGTH ? `must be at most ${MAX_NAME_LENGTH} characters` : undefined;
}
