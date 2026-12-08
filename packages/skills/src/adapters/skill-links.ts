import { lstat, mkdir, readlink, stat, symlink } from "node:fs/promises";
import { join } from "node:path";
import type { LinkResult, SkillLinkSpec } from "../domain/values.ts";
import type { LinkState, SkillLinks } from "../ports.ts";

const info = (path: string) => lstat(path).catch(() => null);

/** Parent folders between the worktree and the link, derived from `excludePattern`. */
function parentsOf(spec: SkillLinkSpec): string[] {
  const segments = spec.excludePattern.split("/").filter(Boolean);
  const worktree = spec.linkPath.slice(0, spec.linkPath.length - spec.excludePattern.length);
  return segments.slice(0, -1).map((_, i) => join(worktree, ...segments.slice(0, i + 1)));
}

async function inspect(spec: SkillLinkSpec): Promise<LinkState> {
  for (const parent of parentsOf(spec)) {
    const s = await info(parent);
    if (s && (s.isSymbolicLink() || !s.isDirectory())) return "blocked";
  }
  const leaf = await info(spec.linkPath);
  if (!leaf) return "free";
  if (leaf.isSymbolicLink()) {
    const current = await readlink(spec.linkPath).catch(() => null);
    if (current === spec.target) return "ours";
  }
  return "occupied";
}

async function link(spec: SkillLinkSpec): Promise<LinkResult> {
  const state = await inspect(spec);
  if (state === "ours") return "in-place";
  if (state === "occupied") return "path-exists";
  if (state === "blocked") return "link-failed";
  try {
    for (const parent of parentsOf(spec)) {
      await mkdir(parent).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "EEXIST") throw error;
      });
    }
    for (const parent of parentsOf(spec)) {
      const s = await info(parent);
      if (!s || s.isSymbolicLink() || !s.isDirectory()) return "link-failed";
    }
    await symlink(spec.target, spec.linkPath, "dir");
    return "created";
  } catch {
    return "link-failed";
  }
}

export function fsSkillLinks(): SkillLinks {
  return {
    isDirectory: (path) =>
      stat(path).then(
        (s) => s.isDirectory(),
        () => false,
      ),
    inspect,
    link,
  };
}
