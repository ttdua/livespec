import type { GitErrorCode } from "@livespec/contracts";

const PATTERNS: readonly (readonly [RegExp, GitErrorCode])[] = [
  [
    /working trees containing submodules|contains modified or untracked files|cannot remove a locked working tree/i,
    "dirty",
  ],
  [/already exists|not an empty directory/i, "exists"],
  [/authentication failed|returned error: 40[13]|terminal prompts disabled/i, "unauthorized"],
  [/not possible to fast-forward|diverging branches/i, "not-fast-forward"],
  [/repository .*not found|returned error: 404/i, "not-found"],
  [/\[rejected\]|non-fast-forward/i, "rejected"],
  [
    /not a git repository|invalid reference|unknown revision|not a valid (object|commit) name|not something we can merge/i,
    "not-found",
  ],
];

/** Map git stderr to a `GitErrorCode`; `fallback` applies when nothing matches. */
export function mapGitError(stderr: string, fallback: GitErrorCode = "failed"): GitErrorCode {
  return PATTERNS.find(([pattern]) => pattern.test(stderr))?.[1] ?? fallback;
}
