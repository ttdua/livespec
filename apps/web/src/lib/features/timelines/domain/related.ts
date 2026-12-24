import type { ChangeId, ShapingId } from "@livespec/contracts";
import type { DeltaOp, DocItem } from "@livespec/durable-docs";
import type { RequestRow } from "@livespec/requests";
import type { RoundView } from "@livespec/reviews";
import type { Survey } from "@livespec/scouts";
import type { UnitView } from "@livespec/units";
import {
  changeItem,
  issueReference,
  newestFirst,
  sessionItems,
  type ListedChange,
} from "./related-items.ts";
import { reviewResult, reviewTitle } from "./review-row.ts";
import { specItems } from "./spec-items.ts";
import type { ChangeFacts, RelatedGroup, RelatedItem, SessionFacts, TimelineRef } from "./types.ts";

export type ChangeRelatedInput = Readonly<{
  facts: ChangeFacts;
  sessions: readonly SessionFacts[];
  surveys: readonly Survey[];
  delta: readonly DeltaOp[];
  living: readonly DocItem[];
  /** The Shaping that created the change, when it could be read. */
  shaping: Readonly<{ id: ShapingId; title: string; status: string }> | undefined;
  /** Issues the change covers. */
  issues: readonly number[];
  /** Every change of the project. */
  changes: readonly ListedChange[];
}>;

const unitItems = (units: readonly UnitView[]): readonly RelatedItem[] =>
  units
    .toSorted((a, b) => a.position - b.position)
    .map((u) => ({
      kind: "dialog",
      ref: { kind: "unit", id: u.id },
      title: u.name,
      state: u.dropped ? "dropped" : u.status,
    }));

function requestItems(requests: readonly RequestRow[]): readonly RelatedItem[] {
  const newest = newestFirst(requests, (r) => r.openedAt);
  const open = newest.filter((r) => r.state === "open");
  return [...open, ...newest.filter((r) => r.state !== "open")].map((r) => ({
    kind: "dialog",
    ref: { kind: "request", id: r.id },
    title: r.ask,
    state: r.state,
  }));
}

function reviewItems(
  rounds: readonly RoundView[],
  units: readonly UnitView[],
): readonly RelatedItem[] {
  return newestFirst(rounds, (r) => r.openedAt).map((r) => {
    const { subject } = r;
    const unit =
      subject.kind === "unit" ? units.find((u) => u.id === subject.unitId)?.name : undefined;
    return {
      kind: "dialog",
      ref: { kind: "review", id: r.id },
      title: reviewTitle(r),
      state: reviewResult(r)?.toLowerCase() ?? "open",
      ...(unit === undefined ? {} : { note: unit }),
    };
  });
}

function originItems({ facts, shaping, issues }: ChangeRelatedInput): readonly RelatedItem[] {
  const id = shaping?.id ?? facts.change.shapingId;
  const origin: readonly RelatedItem[] =
    id === undefined
      ? []
      : [
          {
            kind: "dialog",
            ref: { kind: "shaping", id },
            title: shaping?.title ?? "Shaping",
            state: shaping?.status ?? "",
          },
        ];
  return [
    ...origin,
    ...issues.map((n): RelatedItem => ({
      kind: "reference",
      ref: issueReference(n),
      label: `#${n}`,
    })),
  ];
}

function dependencyItems({ facts, changes }: ChangeRelatedInput): readonly RelatedItem[] {
  const names = new Map<ChangeId, string>(changes.map((c) => [c.id, c.name]));
  const { id, dependsOn } = facts.change;
  return [
    ...dependsOn.map((dep) =>
      changeItem(
        { id: dep, name: names.get(dep) ?? "Change" },
        changes,
        "This change depends on it",
      ),
    ),
    ...changes
      .filter((c) => c.dependsOn.includes(id))
      .map((c) => changeItem(c, changes, "Depends on this change")),
  ];
}

/** The related groups of a change in display order, empty ones kept. */
export function changeRelated(input: ChangeRelatedInput): readonly RelatedGroup[] {
  const { facts, sessions, surveys, delta, living } = input;
  const { units } = facts.units;
  return [
    {
      id: "spec-delta",
      label: "Spec delta",
      items: specItems(delta, living).map((item) => ({ kind: "reference", ...item })),
    },
    { id: "units", label: "Units", items: unitItems(units) },
    { id: "requests", label: "Requests", items: requestItems(facts.requests) },
    { id: "review", label: "Review", items: reviewItems(facts.rounds, units) },
    {
      id: "sessions",
      label: "Sessions",
      items: sessionItems({
        sessions,
        units,
        rounds: facts.rounds,
        surveys,
        attempts: facts.attempts,
      }),
    },
    { id: "origin", label: "Origin", items: originItems(input) },
    { id: "dependencies", label: "Dependencies", items: dependencyItems(input) },
  ];
}

const SUBJECT_LABELS = { change: "Change", shaping: "Shaping" } as const;

/** The one group of a session: the change or Shaping it works for. */
export function sessionRelated(
  subject: Readonly<{ ref: TimelineRef; title: string; state: string }>,
): readonly RelatedGroup[] {
  const label = SUBJECT_LABELS[subject.ref.kind];
  return [{ id: "subject", label, items: [{ kind: "dialog", ...subject }] }];
}
