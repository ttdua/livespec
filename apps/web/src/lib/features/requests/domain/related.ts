import type { Reference } from "@livespec/references";
import type { RequestView } from "@livespec/requests";
import { outcomeLabel } from "./outcome-label.ts";
import { citedReference, namedReference } from "./shown-reference.ts";
import type { EarlierRound, RequestGroup, RequestGroupItem, ShownReference } from "./types.ts";

type GroupId = RequestGroup["id"];

const GROUPS: readonly Readonly<{ id: GroupId; label: string }>[] = [
  { id: "spec", label: "Spec" },
  { id: "work", label: "Work" },
  { id: "code", label: "Code" },
  { id: "review", label: "Review" },
  { id: "origin", label: "Origin" },
  { id: "history", label: "History" },
];

const GROUP_OF: Readonly<Record<Reference["kind"], GroupId>> = {
  requirement: "spec",
  capability: "spec",
  scenario: "spec",
  document: "spec",
  change: "work",
  unit: "work",
  session: "work",
  "pull-request": "code",
  finding: "review",
  shaping: "origin",
  issue: "origin",
  request: "history",
};

/** The id prefix of the finding that stands for a review still running. */
const RUNNING_REVIEW_PREFIX = "round:";

function namedItems(r: RequestView): readonly ShownReference[] {
  const subject =
    r.subject.kind === "change"
      ? namedReference("change", r.subject.changeId)
      : namedReference("shaping", r.subject.shapingId);
  const units = [r.subject.kind === "change" ? r.subject.unitId : undefined, r.origin.unitId];
  const { sessionId } = r.origin;
  return [
    subject,
    ...units.flatMap((id) => (id === undefined ? [] : [namedReference("unit", id)])),
    ...(sessionId === undefined ? [] : [namedReference("session", sessionId)]),
  ];
}

const findingItems = (r: RequestView): readonly ShownReference[] =>
  (r.findings ?? [])
    .filter((f) => !f.id.startsWith(RUNNING_REVIEW_PREFIX))
    .map((f) => namedReference("finding", f.id, f.title));

/**
 * Every item the current round names, each once by kind and id, without the request itself and
 * without a review still running. A cited version wins over an unversioned naming of the same item.
 */
function relatedItems(r: RequestView): readonly ShownReference[] {
  const cited = [...r.content.evidence, ...r.claims.flatMap((c) => c.evidence)];
  const all = [...namedItems(r), ...cited.map(citedReference), ...findingItems(r)];
  const unique = new Map<string, ShownReference>();
  for (const item of all) {
    const { kind, id } = item.reference;
    const key = `${kind}/${id}`;
    if (kind === "request" && id === r.id) continue;
    if (unique.get(key)?.trackVersion !== true) unique.set(key, item);
  }
  return [...unique.values()];
}

const groupItem = (item: ShownReference): RequestGroupItem =>
  item.reference.kind === "session"
    ? { kind: "session", id: item.reference.id }
    : { kind: "reference", ...item };

export function relatedGroups(
  r: RequestView,
  earlier: readonly EarlierRound[],
): readonly RequestGroup[] {
  const items = relatedItems(r);
  const rounds = earlier.map(({ round, outcome }): RequestGroupItem => ({
    kind: "round",
    round,
    outcome: outcomeLabel(outcome.kind),
  }));
  return GROUPS.map(({ id, label }) => ({
    id,
    label,
    items: [
      ...items.filter((i) => GROUP_OF[i.reference.kind] === id).map(groupItem),
      ...(id === "history" ? rounds : []),
    ],
  }));
}
