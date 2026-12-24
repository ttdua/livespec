import type { ShapingDetail } from "@livespec/shapings";

type Finding = ShapingDetail["findings"][number];

/** Where a Shaping finding was seen: `src/a.ts:12`, a command or a link. */
export function evidenceText(evidence: Finding["evidence"][number]): string {
  if (evidence.kind === "file") return `${evidence.path}:${evidence.line}`;
  return evidence.kind === "command" ? evidence.command : evidence.url;
}
