import type { Tree } from "./commit-graph.ts";

/** Checked-out files of one worktree. */
export class WorkingTree {
  branch: string | null;
  head: string;
  files: Map<string, string>;
  hasSubmodules = false;

  constructor(branch: string | null, head: string, tree: Tree) {
    this.branch = branch;
    this.head = head;
    this.files = new Map(tree);
  }

  /**
   * Paths that differ from `headTree`, sorted. An exclude pattern ignores the
   * path equal to it or, when it ends with `/`, every path under it
   * (simplified gitignore: no globs, anchored at the root).
   */
  status(headTree: Tree, excludes: readonly string[]): string[] {
    const paths = new Set([...headTree.keys(), ...this.files.keys()]);
    return [...paths]
      .filter((p) => headTree.get(p) !== this.files.get(p) && !isExcluded(p, excludes))
      .toSorted();
  }

  reset(tree: Tree): void {
    this.files = new Map(tree);
  }
}

export function isExcluded(path: string, excludes: readonly string[]): boolean {
  return excludes.some((e) => (e.endsWith("/") ? path.startsWith(e) : path === e));
}
