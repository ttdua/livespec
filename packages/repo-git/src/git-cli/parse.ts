import type { CommitInfo, GitStatus, Trailer, WorktreeInfo } from "@livespec/contracts";

/** Entries of `git worktree list --porcelain`, paths as git prints them. */
export function parseWorktrees(text: string): WorktreeInfo[] {
  return text
    .split("\n\n")
    .map((block) => block.split("\n"))
    .filter((lines) => lines.some((line) => line.startsWith("worktree ")))
    .map((lines) => {
      const field = (name: string) =>
        lines.find((line) => line.startsWith(`${name} `))?.slice(name.length + 1);
      const ref = field("branch");
      return {
        path: field("worktree") ?? "",
        branch: ref === undefined ? null : ref.replace(/^refs\/heads\//, ""),
        head: field("HEAD") ?? "",
      };
    });
}

function branchOfHeader(header: string): string | null {
  const name = header.replace(/^## /, "");
  if (name.startsWith("HEAD (no branch)")) return null;
  const unborn = /^No commits yet on (\S+)/.exec(name);
  if (unborn?.[1] !== undefined) return unborn[1];
  return (name.split(" ")[0] ?? "").split("...")[0] ?? null;
}

/** Branch and changed paths from `git status --porcelain=v1 -z --branch`. */
export function parseStatus(text: string): Pick<GitStatus, "branch" | "changed"> {
  const entries = text.split("\0").filter((entry) => entry !== "");
  const header = entries.shift() ?? "";
  const changed: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i] ?? "";
    changed.push(entry.slice(3));
    if (entry[0] === "R" || entry[0] === "C") i++;
  }
  return { branch: branchOfHeader(header), changed };
}

const SUBMODULE_ENTRY = /^160000 [^\t]*\t(?<path>.+)$/s;

/** Paths of the submodules in the output of `git ls-files --stage -z`. */
export function parseSubmodulePaths(text: string): string[] {
  return text.split("\0").flatMap((entry) => SUBMODULE_ENTRY.exec(entry)?.groups?.["path"] ?? []);
}

/**
 * Changed files and added plus deleted lines from `git diff --numstat --no-renames -z`;
 * a binary file, printed with `-` counts, adds no line.
 */
export function parseNumstat(text: string): { files: number; lines: number } {
  const entries = text.split("\0").filter((entry) => entry !== "");
  const count = (field: string | undefined) => (field === "-" ? 0 : Number(field));
  const lines = entries.reduce((sum, entry) => {
    const [added, deleted] = entry.split("\t");
    return sum + count(added) + count(deleted);
  }, 0);
  return { files: entries.length, lines };
}

function parseTrailers(text: string): Trailer[] {
  return text
    .split("\n")
    .filter((line) => line.includes(":"))
    .map((line) => {
      const at = line.indexOf(":");
      return { key: line.slice(0, at).trim(), value: line.slice(at + 1).trim() };
    });
}

/**
 * Parse `log --format=%H%x00%P%x00%B%x00%(trailers:only,unfold)`; the message
 * drops the trailer block. Returns `null` for malformed output.
 */
export function parseCommit(text: string): CommitInfo | null {
  const [sha, parents, body, trailerText] = text.split("\0");
  if (sha === undefined || parents === undefined || body === undefined || sha === "") return null;
  const trailers = parseTrailers(trailerText ?? "");
  let message = body.trimEnd();
  if (trailers.length > 0) {
    const cut = message.lastIndexOf("\n\n");
    message = cut < 0 ? "" : message.slice(0, cut).trimEnd();
  }
  return {
    sha,
    parents: parents === "" ? [] : parents.split(" "),
    message,
    trailers,
  };
}
