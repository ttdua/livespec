import type { Tree } from "./commit-graph.ts";

export type MergeTreesResult = { readonly tree: Tree } | { readonly conflicts: string[] };

/**
 * Three-way merge per whole path (design D9); line-level merging is not modelled.
 * A path missing from a tree is deleted there. Conflicts are sorted.
 */
export function mergeTrees(base: Tree, ours: Tree, theirs: Tree): MergeTreesResult {
  const paths = new Set([...base.keys(), ...ours.keys(), ...theirs.keys()]);
  const merged = new Map<string, string>();
  const conflicts: string[] = [];
  for (const path of paths) {
    const b = base.get(path);
    const o = ours.get(path);
    const t = theirs.get(path);
    let value: string | undefined;
    if (o === t || t === b) value = o;
    else if (o === b) value = t;
    else {
      conflicts.push(path);
      continue;
    }
    if (value !== undefined) merged.set(path, value);
  }
  return conflicts.length > 0 ? { conflicts: conflicts.toSorted() } : { tree: merged };
}
