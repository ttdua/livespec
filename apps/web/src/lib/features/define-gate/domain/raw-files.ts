import { applyDelta, render, type DeltaOp, type DocItem } from "@livespec/durable-docs";
import { diffLines, plainText, textLines, type TextDiff } from "#lib/features/references/domain.ts";
import type { RawBlock, RawSpecFile } from "./types.ts";

const filesOf = (docs: readonly DocItem[]): ReadonlyMap<string, string> =>
  new Map(render(docs).map(({ path, content }) => [path, content]));

const withoutNewline = (line: string): string => line.replace(/\n$/, "");

/** The removed lines no added line replaces yet, in their order, by how they read. */
type Unpaired = ReadonlyMap<string, string[]>;

function unpairedOf(removed: string): Unpaired {
  const byReading = new Map<string, string[]>();
  for (const line of textLines(removed).map(withoutNewline)) {
    const reading = plainText(line);
    const alike = byReading.get(reading);
    if (alike === undefined) byReading.set(reading, [line]);
    else alike.push(line);
  }
  return byReading;
}

/**
 * Takes the removed line that `line` replaces out of `unpaired`, and says whether the two differ
 * in their references only.
 */
function changesReference(line: string, unpaired: Unpaired): boolean {
  const alike = unpaired.get(plainText(line));
  if (alike === undefined || alike.length === 0) return false;
  const kept = alike.indexOf(line);
  alike.splice(Math.max(kept, 0), 1);
  return kept < 0;
}

/** The difference of two stored texts as it is shown, cut where a line needs its mark. */
function blocksOf(diff: TextDiff): readonly RawBlock[] {
  const blocks: RawBlock[] = [];
  let lines: TextDiff[number][] = [];
  let unpaired: Unpaired = new Map();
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
      unpaired = unpairedOf(kind === "removed" ? text : "");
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
