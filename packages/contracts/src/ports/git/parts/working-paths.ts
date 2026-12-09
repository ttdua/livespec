/** True iff `path` is relative to the worktree root and has no empty, `.` or `..` segment. */
export function isWorkingPath(path: string): boolean {
  if (path === "" || path.startsWith("/")) return false;
  return path.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

/** A listing prefix ends with `/` and names a working path. */
export function isWorkingPrefix(prefix: string): boolean {
  return prefix.endsWith("/") && isWorkingPath(prefix.slice(0, -1));
}

/** Orders strings by code point (plain `<`), unlike locale-aware `localeCompare`. */
export function compareCodePoints(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
