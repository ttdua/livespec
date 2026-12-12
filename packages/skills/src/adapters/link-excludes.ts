import { domainError, err, ok, type GitPort } from "@livespec/contracts";
import type { LinkExcludes } from "../ports.ts";

export function gitLinkExcludes(git: Pick<GitPort, "addExcludes">): LinkExcludes {
  return {
    async add(worktreeDir, patterns) {
      const r = await git.addExcludes(worktreeDir, patterns);
      return r.ok ? ok(undefined) : err(domainError("failed", r.error.message));
    },
  };
}
