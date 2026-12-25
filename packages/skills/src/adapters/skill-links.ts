import { lstat, mkdir, readlink, stat, symlink, unlink } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import type { LinkResult, SkillLinkSpec } from "../domain/values.ts";
import type { LinkState, SkillLinks } from "../ports.ts";
import { whenMissing } from "./fs-util.ts";

const info = (path: string) => lstat(path).catch(whenMissing(null));

/** Parent folders between the worktree and the link, derived from `excludePattern`. */
function parentsOf(spec: SkillLinkSpec): string[] {
  const segments = spec.excludePattern.split("/").filter(Boolean);
  const worktree = spec.linkPath.slice(0, spec.linkPath.length - spec.excludePattern.length);
  return segments.slice(0, -1).map((_, i) => join(worktree, ...segments.slice(0, i + 1)));
}

const placeState =
  (versionsDir: string) =>
  async (spec: SkillLinkSpec): Promise<LinkState> => {
    for (const parent of parentsOf(spec)) {
      const s = await info(parent);
      if (s && (s.isSymbolicLink() || !s.isDirectory())) return "blocked";
    }
    const leaf = await info(spec.linkPath);
    if (!leaf) return "free";
    if (leaf.isSymbolicLink()) {
      const current = await readlink(spec.linkPath).catch(whenMissing(null));
      if (current === spec.target) return "ours";
      // A link into the pinned versions folder was left by livespec for an earlier version.
      if (
        current !== null &&
        resolve(dirname(spec.linkPath), current).startsWith(versionsDir + sep)
      )
        return "stale";
    }
    return "occupied";
  };

/** The state of the link's place; `blocked` when the place cannot be checked. */
const inspectIn = (versionsDir: string) => {
  const state = placeState(versionsDir);
  return (spec: SkillLinkSpec): Promise<LinkState> => state(spec).catch(() => "blocked");
};

const linkIn =
  (inspect: (spec: SkillLinkSpec) => Promise<LinkState>) =>
  async (spec: SkillLinkSpec): Promise<LinkResult> => {
    const state = await inspect(spec);
    if (state === "ours") return "in-place";
    if (state === "occupied") return "path-exists";
    if (state === "blocked") return "link-failed";
    try {
      for (const parent of parentsOf(spec)) {
        await mkdir(parent).catch((error: unknown) => {
          if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
        });
      }
      for (const parent of parentsOf(spec)) {
        const s = await info(parent);
        if (!s || s.isSymbolicLink() || !s.isDirectory()) return "link-failed";
      }
      if (state === "stale") await unlink(spec.linkPath);
      await symlink(spec.target, spec.linkPath, "dir");
      return "created";
    } catch {
      return "link-failed";
    }
  };

/** `skillsRoot` is the materialiser root; links into its `v/` folder count as owned by livespec. */
export function fsSkillLinks(skillsRoot: string): SkillLinks {
  const inspect = inspectIn(join(resolve(skillsRoot), "v"));
  return {
    isDirectory: (path) => stat(path).then((s) => s.isDirectory(), whenMissing(false)),
    inspect,
    link: linkIn(inspect),
  };
}
