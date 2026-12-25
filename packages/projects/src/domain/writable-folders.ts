import type { IssueCollector } from "./issues.ts";

const MAX_FOLDERS = 50;
const CONTROL = /\p{Cc}/u;
const DOT_SEGMENTS: ReadonlySet<string> = new Set(["", ".", ".."]);

function objectionTo(folder: unknown, earlier: ReadonlySet<string>): string | undefined {
  if (typeof folder !== "string") return "must be a string";
  if (folder === "") return "must not be empty";
  if (folder.startsWith("/")) return "must be relative to the worktree";
  if (CONTROL.test(folder) || folder.includes("\\")) {
    return "must not hold a control character or a backslash";
  }
  const segments = folder.split("/");
  if (segments.some((segment) => DOT_SEGMENTS.has(segment))) {
    return "must not have an empty, `.` or `..` segment";
  }
  if (segments.some((segment) => segment.toLowerCase() === ".git")) {
    return "must not have a `.git` segment";
  }
  return earlier.has(folder) ? "repeats an earlier folder" : undefined;
}

/**
 * The folders of a worktree that reviewers and verifiers may write to: at most 50 distinct relative
 * paths with `/` between segments. Returns `undefined` after reporting an issue at `path` for the
 * list, or at `<path>.<index>` for an entry.
 */
export function checkWritableFolders(
  c: IssueCollector,
  path: string,
  value: unknown,
): readonly string[] | undefined {
  if (!Array.isArray(value)) {
    c.at(path, "must be a list of folders");
    return undefined;
  }
  if (value.length > MAX_FOLDERS) {
    c.at(path, `must hold at most ${MAX_FOLDERS} folders`);
    return undefined;
  }
  const folders = new Set<string>();
  let refused = false;
  for (const [index, folder] of value.entries()) {
    const objection = objectionTo(folder, folders);
    if (objection === undefined) folders.add(String(folder));
    else {
      c.at(`${path}.${index}`, objection);
      refused = true;
    }
  }
  return refused ? undefined : [...folders];
}
