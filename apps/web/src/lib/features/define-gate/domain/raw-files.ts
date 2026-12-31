import { applyDelta, render, type DeltaOp, type DocItem } from "@livespec/durable-docs";
import { diffLines, plainText, textLines, type TextDiff } from "#lib/features/references/domain.ts";
import type { RawBlock, RawSpecFile } from "./types.ts";

const filesOf = (docs: readonly DocItem[]): ReadonlyMap<string, string> =>
  new Map(render(docs).map(({ path, content }) => [path, content]));

const withoutNewline = (line: string): string => line.replace(/\n$/, "");

/**
 * Takes the removed line that `line` replaces out of `unpaired`, and says whether the two differ
 * in their references only.
 */
function changesReference(line: string, unpaired: string[]): boolean {
  const kept = unpaired.indexOf(line);
  if (kept >= 0) {
    unpaired.splice(kept, 1);
    return false;
  }
  const at = unpaired.findIndex((old) => plainText(old) === plainText(line));
  if (at < 0) return false;
  unpaired.splice(at, 1);
  return true;
}

/** The difference of two stored texts as it is shown, cut where a line needs its mark. */
function blocksOf(diff: TextDiff): readonly RawBlock[] {
  const blocks: RawBlock[] = [];
  let lines: TextDiff[number][] = [];
  let unpaired: string[] = [];
  const close = (): void => {
    if (lines.length > 0) blocks.push({ lines, referenceChanged: false });
    lines = [];
  };
  const added = (text: string): void => {
    const last = lines.at(-1);
    if (last?.kind === "added") lines[lines.length - 1] = { kind: "added", text: last.text + text };
    else lines.push({ kind: "added", text });
  };
  for (const { kind, text } of diff) {
    if (kind !== "added") {
      lines.push({ kind, text: plainText(text) });
      unpaired = kind === "removed" ? textLines(text).map(withoutNewline) : [];
      continue;
    }
    for (const line of textLines(text)) {
      if (!changesReference(withoutNewline(line), unpaired)) {
        added(plainText(line));
        continue;
      }
      close();
      const marked = { kind, text: plainText(withoutNewline(line)) };
      blocks.push({ lines: [marked], referenceChanged: true });
    }
  }
  close();
  return blocks;
}

/**
 * The spec files the delta touches, each as a line difference, sorted by path. References are
 * compared as stored and shown as their labels, so no id is in the result.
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
    return old === next ? [] : [{ path, blocks: blocksOf(diffLines(old, next)) }];
  });
}
