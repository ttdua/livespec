import { applyDelta, render, type DeltaOp, type DocItem } from "@livespec/durable-docs";
import { diffLines, plainText, textLines, type TextDiff } from "#lib/features/references/domain.ts";
import { changedReferences } from "./reference-marks.ts";
import type { RawBlock, RawSpecFile } from "./types.ts";

const filesOf = (docs: readonly DocItem[]): ReadonlyMap<string, string> =>
  new Map(render(docs).map(({ path, content }) => [path, content]));

/** The difference with every added part cut into its lines, so that each can be paired. */
const byAddedLine = (diff: TextDiff): TextDiff =>
  diff.flatMap((part) =>
    part.kind === "added"
      ? textLines(part.text).map((text) => ({ kind: part.kind, text }))
      : [part],
  );

/** The difference of two stored texts as it is shown, cut where a line needs its mark. */
function blocksOf(diff: TextDiff, marked: ReadonlySet<TextDiff[number]>): readonly RawBlock[] {
  const blocks: RawBlock[] = [];
  let lines: TextDiff[number][] = [];
  const close = (): void => {
    if (lines.length > 0) blocks.push({ lines, referenceChanged: false });
    lines = [];
  };
  const added = (text: string): void => {
    const last = lines.at(-1);
    if (last?.kind === "added") lines[lines.length - 1] = { kind: "added", text: last.text + text };
    else lines.push({ kind: "added", text });
  };
  for (const part of diff) {
    const { kind, text } = part;
    if (marked.has(part)) {
      close();
      const line = { kind, text: plainText(text.replace(/\n$/, "")) };
      blocks.push({ lines: [line], referenceChanged: true });
    } else if (kind === "added") added(plainText(text));
    else lines.push({ kind, text: plainText(text) });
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
  const files = [...new Set([...before.keys(), ...after.keys()])].toSorted().flatMap((path) => {
    const old = before.get(path) ?? "";
    const next = after.get(path) ?? "";
    return old === next ? [] : [{ path, diff: byAddedLine(diffLines(old, next)) }];
  });
  const marked = changedReferences(files.map((file) => file.diff));
  return files.map(({ path, diff }) => ({ path, blocks: blocksOf(diff, marked) }));
}
