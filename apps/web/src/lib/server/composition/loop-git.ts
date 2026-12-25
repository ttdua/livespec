import type { ChangeId, DomainError, GitPort, Result } from "@livespec/contracts";
import type { LoopGit } from "@livespec/fix-loop";
import type { ProjectService } from "@livespec/projects";
import { changePath } from "@livespec/repo-git";
import type { ChangeLocation, ChangeRefs } from "./change-refs.ts";

export type LoopGitDeps = {
  readonly refs: ChangeRefs;
  readonly projects: () => Pick<ProjectService, "get">;
  readonly git: Pick<GitPort, "mergeBase" | "diffStat" | "resolveRef">;
};

async function located(d: LoopGitDeps, changeId: ChangeId): Promise<ChangeLocation> {
  const found = await d.refs(changeId);
  if (found === undefined) throw new Error(`change ${changeId} has no worktree`);
  return found;
}

function valueOf<T>(what: string, r: Result<T, DomainError<string>>): T {
  if (!r.ok) throw new Error(`${what}: ${r.error.code}`);
  return r.value;
}

/** Commit ranges read in the change worktree; every failure throws. */
export function loopGitOf(d: LoopGitDeps): LoopGit {
  return {
    changeWorktree: async (changeId) => changePath((await located(d, changeId)).ref),
    head: async (changeId) => {
      const { ref } = await located(d, changeId);
      return valueOf("change head", await d.git.resolveRef(changePath(ref), "HEAD"));
    },
    reviewBase: async (changeId, head) => {
      const { projectId, ref } = await located(d, changeId);
      const project = valueOf("review base", await d.projects().get(projectId));
      const base = await d.git.mergeBase(changePath(ref), head, project.integrationBranch);
      return valueOf("review base", base);
    },
    diffStat: async (changeId, from, to) => {
      const { ref } = await located(d, changeId);
      return valueOf("diff size", await d.git.diffStat(changePath(ref), from, to));
    },
  };
}
