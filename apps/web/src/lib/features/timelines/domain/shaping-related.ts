import { formatReference, parseReference, type Reference } from "@livespec/references";
import type { DocItem } from "@livespec/durable-docs";
import type { Survey } from "@livespec/scouts";
import type { ShapingDetail, ShapingSource } from "@livespec/shapings";
import { evidenceText } from "./evidence.ts";
import { changeItem, issueReference, sessionItems, type ListedChange } from "./related-items.ts";
import { livingSpecItem } from "./spec-items.ts";
import type { RelatedGroup, RelatedItem, SessionFacts } from "./types.ts";

const sourceKey = (s: ShapingSource): string =>
  s.kind === "issue"
    ? `issue:${s.number}`
    : s.kind === "message"
      ? `message:${s.messageId}`
      : `reference:${s.ref}`;

/** `ref` is `<kind>/<id>`; a version that is no number does not matter, as the item is shown as it is now. */
function referenceOf({ ref, version }: Extract<ShapingSource, { kind: "reference" }>) {
  const parsed = parseReference(`ref:${ref}@${version}`);
  return parsed.ok ? parsed : parseReference(`ref:${ref}@1`);
}

const capitalised = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

const SPEC_KINDS: ReadonlySet<Reference["kind"]> = new Set([
  "capability",
  "requirement",
  "document",
]);

/** Whether a reference is to a spec item. */
const namesSpecItem = ({ kind }: Reference): boolean => kind === "scenario" || SPEC_KINDS.has(kind);

/** Whether a source names a spec item, whose title or name only the living docs tell. */
export const referencesSpecItem = (sources: readonly ShapingSource[]): boolean =>
  sources.some((source) => {
    if (source.kind !== "reference") return false;
    const parsed = referenceOf(source);
    return parsed.ok && namesSpecItem(parsed.value);
  });

/** The item's name as far as it is known here, else its kind: `Requirement`. */
function referenceLabel({ kind, id }: Reference, changes: readonly ListedChange[]): string {
  if (kind === "issue" || kind === "pull-request") return `#${id}`;
  const name = kind === "change" ? changes.find((c) => c.id === id)?.name : undefined;
  return name ?? capitalised(kind);
}

function sourceItem(
  source: ShapingSource,
  { changes, living, scenarioNames }: ShapingRelatedInput,
): RelatedItem {
  if (source.kind === "issue") {
    const label = `#${source.number} ${source.title}`;
    return { kind: "reference", ref: issueReference(source.number), label };
  }
  if (source.kind === "message") {
    const ref = { kind: "message", id: source.messageId };
    return { kind: "dialog", ref, title: "Chat message", state: "" };
  }
  const parsed = referenceOf(source);
  if (!parsed.ok) {
    return {
      kind: "dialog",
      ref: { kind: "source", id: source.ref },
      title: source.ref,
      state: "",
    };
  }
  const ref = formatReference(parsed.value);
  const spec = livingSpecItem(parsed.value, living);
  if (spec !== undefined) return { kind: "reference", ref, ...spec };
  const scenario =
    parsed.value.kind === "scenario" ? scenarioNames.get(parsed.value.id) : undefined;
  if (scenario !== undefined) {
    return { kind: "reference", ref, label: scenario, itemKind: "scenario" };
  }
  if (namesSpecItem(parsed.value)) {
    return { kind: "reference", label: capitalised(parsed.value.kind) };
  }
  return { kind: "reference", ref, label: referenceLabel(parsed.value, changes) };
}

export type ShapingRelatedInput = Readonly<{
  detail: ShapingDetail;
  sessions: readonly SessionFacts[];
  surveys: readonly Survey[];
  /** Every change of the project. */
  changes: readonly ListedChange[];
  /** The living docs; needed only when `referencesSpecItem` holds for the sources. */
  living: readonly DocItem[];
  /** Names of the living scenarios by reference id; empty when no source names one. */
  scenarioNames: ReadonlyMap<string, string>;
}>;

const findingItems = (detail: ShapingDetail): readonly RelatedItem[] =>
  detail.findings.map((f) => ({
    kind: "dialog",
    ref: { kind: "shaping-finding", id: `${detail.id}~${f.seq}` },
    title: f.claim,
    state: f.status,
    ...(f.evidence.length === 0 ? {} : { note: f.evidence.map(evidenceText).join(", ") }),
  }));

function outcomeItems({ detail, changes }: ShapingRelatedInput): readonly RelatedItem[] {
  if (detail.state.stage !== "approved") return [];
  const { created, amended } = detail.state.outcome;
  return [
    ...created.map((c) => changeItem(c, changes, "Created")),
    ...amended.map((c) => changeItem(c, changes, "Adjusted")),
  ];
}

/** The related groups of a Shaping in display order, empty ones kept; a source in its last version. */
export function shapingRelated(input: ShapingRelatedInput): readonly RelatedGroup[] {
  const { detail, sessions, surveys } = input;
  const sources = new Map(detail.sources.map((s) => [sourceKey(s), s]));
  return [
    {
      id: "sources",
      label: "Sources",
      items: [...sources.values()].map((s) => sourceItem(s, input)),
    },
    {
      id: "related-issues",
      label: "Related issues",
      items: detail.related.map((r) => ({
        kind: "reference",
        ref: issueReference(r.number),
        label: `#${r.number} ${r.title}`,
        note: r.reason,
      })),
    },
    { id: "findings", label: "Findings", items: findingItems(detail) },
    {
      id: "sessions",
      label: "Sessions",
      items: sessionItems({ sessions, surveys, units: [], rounds: [], attempts: [] }),
    },
    { id: "changes", label: "Changes", items: outcomeItems(input) },
  ];
}
