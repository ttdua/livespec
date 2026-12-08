/** True iff `path` is relative to the worktree root and has no empty, `.` or `..` segment. */
export function isWorkingPath(path: string): boolean {
  if (path === "" || path.startsWith("/")) return false;
  return path.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");
}
