import { isRecord, type ProjectId } from "@livespec/contracts";
import type { Shaping, ShapingOutcome, ShapingSource } from "./shaping.ts";

export const LIVESPEC_LABEL_PREFIX = "livespec:";
export const LIVESPEC_LABEL_COLOR = "5319e7";

export type ShapingEffectKind =
  | "shaping.issue-label"
  | "shaping.issue-comment"
  | "shaping.change-issue";

export type IssueLabelPayload = Readonly<{ projectId: ProjectId; issue: number; label: string }>;
export type IssueCommentPayload = Readonly<{ projectId: ProjectId; issue: number; body: string }>;
export type ChangeIssuePayload = Readonly<{
  projectId: ProjectId;
  label: string;
  title: string;
  body: string;
}>;

export type PlannedEffect = Readonly<{
  kind: ShapingEffectKind;
  key: string;
  payload: IssueLabelPayload | IssueCommentPayload | ChangeIssuePayload;
}>;

const isProjectField = (v: Record<string, unknown>) => typeof v.projectId === "string";
const isIssueNumber = (n: unknown) => typeof n === "number" && Number.isInteger(n);

export const isIssueLabelPayload = (v: unknown): v is IssueLabelPayload =>
  isRecord(v) && isProjectField(v) && isIssueNumber(v.issue) && typeof v.label === "string";

export const isIssueCommentPayload = (v: unknown): v is IssueCommentPayload =>
  isRecord(v) && isProjectField(v) && isIssueNumber(v.issue) && typeof v.body === "string";

export const isChangeIssuePayload = (v: unknown): v is ChangeIssuePayload =>
  isRecord(v) &&
  isProjectField(v) &&
  typeof v.label === "string" &&
  typeof v.title === "string" &&
  typeof v.body === "string";

/** The line that ends a planned comment body and makes its delivery idempotent. */
export const commentMarker = (key: string): string => `<!-- livespec:${key} -->`;

type Covering = Readonly<{
  name: string;
  covers: readonly number[];
  changeId: string;
  index?: number;
}>;

function coverings(shaping: Shaping, outcome: ShapingOutcome): readonly Covering[] {
  const brief = shaping.brief;
  const created = outcome.created.map((c) => ({
    name: c.name,
    changeId: c.id,
    index: c.index,
    covers: brief?.changes[c.index]?.covers ?? [],
  }));
  const amended = outcome.amended.map((a) => ({
    name: a.name,
    changeId: a.id,
    covers: brief?.amendments.find((m) => m.changeId === a.id)?.covers ?? [],
  }));
  return [...created, ...amended];
}

function commentBody(names: readonly string[], reason: string | undefined, key: string): string {
  const lead =
    names.length > 0
      ? `Shaped into: ${names.map((n) => `\`${n}\``).join(", ")}.`
      : `Shaping closed without a change: ${reason ?? "no reason given"}`;
  return `${lead}\n\n${commentMarker(key)}`;
}

const TITLE_MAX = 120;

/** First line of the text, cut to 120 characters (trimmed, `…` when cut). */
function issueTitle(text: string): string {
  const line = (text.split("\n")[0] ?? "").trim();
  return line.length <= TITLE_MAX ? line : `${line.slice(0, TITLE_MAX - 1).trimEnd()}…`;
}

/** The forge effects an approval enqueues; nothing is written to the forge before approval. */
export function planEffects(
  shaping: Shaping,
  sources: readonly ShapingSource[],
  outcome: ShapingOutcome,
): readonly PlannedEffect[] {
  const all = coverings(shaping, outcome);
  const effects: PlannedEffect[] = [];
  const projectId = shaping.projectId;
  const label = (name: string) => `${LIVESPEC_LABEL_PREFIX}${name}`;
  for (const c of all) {
    for (const issue of new Set(c.covers)) {
      effects.push({
        kind: "shaping.issue-label",
        key: `shaping:${shaping.id}:label:${issue}:${label(c.name)}`,
        payload: { projectId, issue, label: label(c.name) },
      });
    }
  }
  const issues = new Set<number>();
  for (const s of sources) if (s.kind === "issue") issues.add(s.number);
  for (const c of all) for (const n of c.covers) issues.add(n);
  for (const issue of issues) {
    const covering = all.filter((c) => c.covers.includes(issue));
    const names = (covering.length > 0 ? covering : all).map((c) => c.name);
    const key = `shaping:${shaping.id}:comment:${issue}`;
    effects.push({
      kind: "shaping.issue-comment",
      key,
      payload: { projectId, issue, body: commentBody(names, outcome.noChangeReason, key) },
    });
  }
  for (const c of all) {
    if (c.index === undefined || c.covers.length > 0) continue;
    const proposed = shaping.brief?.changes[c.index];
    effects.push({
      kind: "shaping.change-issue",
      key: `shaping:${shaping.id}:issue:${c.changeId}`,
      payload: {
        projectId,
        label: label(c.name),
        title: issueTitle(proposed?.intent ?? c.name),
        body: [proposed?.intent, proposed === undefined ? undefined : `Scope: ${proposed.scope}`]
          .filter((l): l is string => typeof l === "string" && l !== "")
          .join("\n\n"),
      },
    });
  }
  return effects;
}
