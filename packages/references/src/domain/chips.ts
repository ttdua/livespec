import { formatReference, parseReference, type Reference } from "./reference.ts";

export type Chip = Readonly<{ label: string; reference: Reference; start: number; end: number }>;

const CHIP = /@\[((?:\\.|[^\]\\])*)\]\((ref:[^)\s]+)\)/g;

export function formatChip(label: string, ref: Reference): string {
  return `@[${label.replace(/[\\\]]/g, "\\$&")}](${formatReference(ref)})`;
}

export function extractChips(text: string): readonly Chip[] {
  const chips: Chip[] = [];
  for (const m of text.matchAll(CHIP)) {
    const [, rawLabel, refText] = m;
    if (rawLabel === undefined || refText === undefined) continue;
    const parsed = parseReference(refText);
    if (!parsed.ok) continue;
    chips.push({
      label: rawLabel.replace(/\\(.)/g, "$1"),
      reference: parsed.value,
      start: m.index,
      end: m.index + m[0].length,
    });
  }
  return chips;
}
