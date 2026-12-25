import type { Commit, CommitGraph, Tree } from "./commit-graph.ts";
import { mergeTrees } from "./merge-trees.ts";

const EMPTY: Tree = new Map();

const treeOf = (graph: CommitGraph, sha: string | undefined): Tree =>
  (sha === undefined ? undefined : graph.get(sha)?.tree) ?? EMPTY;

const sameTree = (a: Tree, b: Tree): boolean =>
  a.size === b.size && [...a].every(([path, content]) => b.get(path) === content);

/** What a commit changes against its first parent, comparable between commits; no merge has one. */
function patchOf(graph: CommitGraph, commit: Commit): string | undefined {
  if (commit.parents.length > 1) return undefined;
  const before = treeOf(graph, commit.parents[0]);
  const paths = [...new Set([...before.keys(), ...commit.tree.keys()])].toSorted();
  return JSON.stringify(
    paths
      .filter((path) => before.get(path) !== commit.tree.get(path))
      .map((path) => [path, before.get(path) ?? null, commit.tree.get(path) ?? null]),
  );
}

/** The commit that `commit` was merged onto, past every commit a rebase made for `head`. */
function mergedOnto(graph: CommitGraph, commit: string, head: string): string | undefined {
  const patches = new Set(
    graph.only(head, commit).map((sha) => patchOf(graph, graph.get(sha)!) ?? sha),
  );
  let onto = graph.get(commit)?.parents[0];
  for (let sha: string | undefined = commit; sha !== undefined;) {
    const current = graph.get(sha);
    const patch = current === undefined ? undefined : patchOf(graph, current);
    if (patch === undefined || !patches.has(patch) || graph.isAncestor(sha, head)) break;
    sha = onto = current?.parents[0];
  }
  return onto;
}

/** Whether `commit` holds the work of `head`, by merging `head` again where `commit` was merged. */
export function containsWork(graph: CommitGraph, commit: string, head: string): boolean {
  if (graph.isAncestor(head, commit)) return true;
  const tree = treeOf(graph, commit);
  const onto = mergedOnto(graph, commit, head);
  if (onto === undefined) return sameTree(treeOf(graph, head), tree);
  const base = graph.mergeBase(onto, head);
  if (base === undefined) return false;
  const again = mergeTrees(treeOf(graph, base), treeOf(graph, onto), treeOf(graph, head));
  return "tree" in again && sameTree(again.tree, tree);
}
