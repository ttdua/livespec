import { applyDelta, render, type DeltaOp, type DocItem } from "@livespec/durable-docs";
import { diffLines, plainText } from "#lib/features/references/domain.ts";
import type { RawSpecFile } from "./types.ts";

const filesOf = (docs: readonly DocItem[]): ReadonlyMap<string, string> =>
  new Map(render(docs).map(({ path, content }) => [path, plainText(content)]));

/**
 * The spec files the delta touches, each as a line difference, sorted by path. A reference chip
 * reads as its label, so a file whose chips changed only their target or version is left out.
 */
export function rawFiles(
  living: readonly DocItem[],
  ops: readonly DeltaOp[],
): readonly RawSpecFile[] {
  const ids = new Set(living.map((item) => item.id));
  const applicable = ops.filter((o) => o.op === "add" || ids.has(o.itemId));
  const before = filesOf(living);
  const after = filesOf(applyDelta(living, applicable));
  return [...new Set([...before.keys(), ...after.keys()])].toSorted().flatMap((path) => {
    const old = before.get(path) ?? "";
    const next = after.get(path) ?? "";
    return old === next ? [] : [{ path, lines: diffLines(old, next) }];
  });
}
