import { extractChips, type Reference } from "@livespec/references";

export type TextSegment =
  | { kind: "text"; text: string }
  | { kind: "chip"; label: string; ref: Reference; forge: boolean };

const isForge = (ref: Reference): boolean => ref.kind === "issue" || ref.kind === "pull-request";

/** Splits a stored text into plain text and chips; text segments are never parsed further. */
export function textSegments(text: string): readonly TextSegment[] {
  const segments: TextSegment[] = [];
  let at = 0;
  for (const chip of extractChips(text)) {
    if (chip.start > at) segments.push({ kind: "text", text: text.slice(at, chip.start) });
    segments.push({
      kind: "chip",
      label: chip.label,
      ref: chip.reference,
      forge: isForge(chip.reference),
    });
    at = chip.end;
  }
  if (at < text.length) segments.push({ kind: "text", text: text.slice(at) });
  return segments;
}
