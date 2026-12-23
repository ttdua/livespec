import type { Finding, Shaping, ShapingSource } from "./shaping.ts";

export const sourceRef = (s: ShapingSource): string =>
  s.kind === "issue"
    ? `issue#${s.number}@${s.version}`
    : s.kind === "message"
      ? `message:${s.messageId}@${s.version}`
      : `ref:${s.ref}@${s.version}`;

/** What a source is, whatever its version. */
export const sourceIdentity = (s: ShapingSource): string =>
  s.kind === "issue"
    ? `issue:${s.number}`
    : s.kind === "message"
      ? `message:${s.messageId}`
      : `reference:${s.ref}`;

/** One source per identity: the last one given (sources are in storage order). */
export const latestSources = (sources: readonly ShapingSource[]): readonly ShapingSource[] => [
  ...new Map(sources.map((s) => [sourceIdentity(s), s])).values(),
];

const section = (title: string, lines: readonly string[]): string[] =>
  lines.length === 0 ? [] : [`${title}:`, ...lines.map((l) => `- ${l}`)];

/** The context package of the proposed change at `index`: its part of the brief, decisions, findings. */
export function contextOf(
  shaping: Shaping,
  index: number,
  sources: readonly ShapingSource[],
  findings: readonly Finding[],
): { summary: string; references: readonly string[] } {
  const brief = shaping.brief;
  const change = brief?.changes[index];
  if (brief === undefined || change === undefined) return { summary: "", references: [] };
  const summary = [
    `Intent: ${change.intent}`,
    `Scope: ${change.scope}`,
    `Out of scope: ${change.outOfScope}`,
    ...section("Constraints", change.constraints),
    ...section("Open questions", change.openQuestions),
    ...section("Decisions", brief.decisions),
    ...section(
      "Findings",
      findings.map((f) => `${f.claim} (${f.status})`),
    ),
  ].join("\n");
  const current = latestSources(sources);
  const known = new Set(current.flatMap((s) => (s.kind === "issue" ? [s.number] : [])));
  const references = [
    ...current.map(sourceRef),
    ...change.covers.filter((n) => !known.has(n)).map((n) => `issue#${n}`),
    ...change.affected,
  ];
  return { summary, references: [...new Set(references)] };
}
