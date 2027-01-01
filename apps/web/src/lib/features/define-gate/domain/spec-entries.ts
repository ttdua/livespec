import {
  compareCodePoints,
  type DeltaOp,
  type DocItem,
  type StoredTagged,
} from "@livespec/durable-docs";
import type { DocId } from "@livespec/contracts";
import { diffWords } from "#lib/features/references/domain.ts";
import { requirementTarget } from "./comment-targets.ts";
import { assertNever } from "./exhaustive.ts";
import { scenarioCards } from "./scenario-cards.ts";
import type { CapabilityGroup, EntryMark, SpecChanges, SpecEntry } from "./types.ts";

/** One item as the delta finds it and leaves it. */
type Touched = Readonly<{
  id: DocId;
  seq: number;
  before?: StoredTagged;
  after?: StoredTagged;
}>;

/** The name of an item of `kind`, or the kind in words when it cannot be resolved. */
type Names = (id: DocId, kind: "capability" | "decision") => string;

const OTHER_KINDS = ["glossary-term", "decision", "product", "constraints"] as const;

/** The content an add or change operation writes. */
function written(o: DeltaOp): StoredTagged | undefined {
  switch (o.kind) {
    case "capability":
      return o.content === null ? undefined : { kind: o.kind, content: o.content };
    case "requirement":
      return o.content === null ? undefined : { kind: o.kind, content: o.content };
    case "product":
    case "constraints":
      return o.content === null ? undefined : { kind: o.kind, content: o.content };
    case "glossary-term":
      return o.content === null ? undefined : { kind: o.kind, content: o.content };
    case "decision":
      return o.content === null ? undefined : { kind: o.kind, content: o.content };
    default:
      return assertNever(o);
  }
}

function titleOf(item: StoredTagged): string {
  switch (item.kind) {
    case "capability":
    case "requirement":
      return item.content.name;
    case "product":
      return "Product";
    case "constraints":
      return "Constraints";
    case "glossary-term":
      return item.content.term;
    case "decision":
      return item.content.title;
    default:
      return assertNever(item);
  }
}

/** The text fields of an item by their label. */
function textsOf(item: StoredTagged, names: Names): Readonly<Record<string, string>> {
  switch (item.kind) {
    case "capability":
      return { Purpose: item.content.purpose, "Owned paths": item.content.paths.join("\n") };
    case "requirement":
      return {
        Capability: names(item.content.capabilityId, "capability"),
        Text: item.content.text,
      };
    case "product":
    case "constraints":
      return { Text: item.content.text };
    case "glossary-term":
      return { Definition: item.content.definition };
    case "decision": {
      const { body, status, supersededBy } = item.content;
      const by = supersededBy === null ? "" : names(supersededBy, "decision");
      return { Body: body, Status: status, "Superseded by": by };
    }
    default:
      return assertNever(item);
  }
}

function fieldsOf({ before, after }: Touched, names: Names): SpecEntry["fields"] {
  const old = before === undefined ? undefined : textsOf(before, names);
  const next = after === undefined ? undefined : textsOf(after, names);
  return Object.entries(next ?? old ?? {}).flatMap(([label, text]) => {
    const was = old?.[label] ?? "";
    const diff =
      old === undefined || next === undefined ? diffWords(text, text) : diffWords(was, text);
    const moved =
      label !== "Capability" || (old !== undefined && next !== undefined && was !== text);
    return diff.length === 0 || !moved ? [] : [{ label, diff }];
  });
}

const markOf = ({ before, after }: Touched): EntryMark => {
  if (before === undefined) return "new";
  return after === undefined ? "removed" : "changed";
};

const scenariosOf = (item: StoredTagged | undefined) =>
  item?.kind === "requirement" ? item.content.scenarios : [];

function entryOf(touched: Touched, names: Names): SpecEntry | undefined {
  const { id, before, after } = touched;
  const now = after ?? before;
  if (now === undefined) return undefined;
  const title = titleOf(now);
  return {
    key: id,
    kind: now.kind,
    mark: markOf(touched),
    title: diffWords(before === undefined ? title : titleOf(before), title),
    fields: fieldsOf(touched, names),
    scenarios: scenarioCards(id, scenariosOf(before), scenariosOf(after)),
    ...(now.kind === "requirement" ? { target: requirementTarget(id) } : {}),
    label: title,
  };
}

const removedCapabilities = (ops: readonly DeltaOp[]): ReadonlySet<DocId> =>
  new Set(ops.filter((o) => o.kind === "capability" && o.op === "remove").map((o) => o.itemId));

/**
 * The items the delta touches, those removed with their capability included. An operation on an
 * item that is gone is left out, as the docs with the delta applied leave it out.
 */
function touchedBy(living: ReadonlyMap<DocId, DocItem>, ops: readonly DeltaOp[]): Touched[] {
  const gone = removedCapabilities(ops);
  const orphaned = (item: StoredTagged | undefined): boolean =>
    item?.kind === "requirement" && gone.has(item.content.capabilityId);
  const own = ops.flatMap((o): Touched[] => {
    const before = living.get(o.itemId);
    if (o.op !== "add" && before === undefined) return [];
    const next = o.op === "remove" ? undefined : written(o);
    const after = before !== undefined && orphaned(next) ? undefined : next;
    const touched = { id: o.itemId, seq: o.seq, ...(after === undefined ? {} : { after }) };
    return [before === undefined ? touched : { ...touched, before }];
  });
  const touched = new Set(own.map(({ id }) => id));
  const cascaded = [...living.values()]
    .filter((item) => orphaned(item) && !touched.has(item.id))
    .map((item) => ({ id: item.id, seq: 0, before: item }));
  return [...own, ...cascaded];
}

const kindOf = ({ after, before }: Touched) => (after ?? before)?.kind;

const positionOf = ({ after, before }: Touched): number => {
  const now = after ?? before;
  return now?.kind === "requirement" ? now.content.position : 0;
};

const capabilityOf = ({ after, before }: Touched): DocId | undefined => {
  const now = after ?? before;
  return now?.kind === "requirement" ? now.content.capabilityId : undefined;
};

const entries = (touched: readonly Touched[], names: Names): SpecEntry[] =>
  touched.flatMap((one) => entryOf(one, names) ?? []);

function groups(touched: readonly Touched[], names: Names): readonly CapabilityGroup[] {
  const requirements = touched.filter((one) => kindOf(one) === "requirement");
  const own = new Map(
    touched.filter((one) => kindOf(one) === "capability").map((one) => [one.id, one]),
  );
  const ids = new Set([...own.keys(), ...requirements.flatMap((one) => capabilityOf(one) ?? [])]);
  return [...ids]
    .map((id) => ({ id, name: names(id, "capability") }))
    .toSorted((a, b) => compareCodePoints(a.name, b.name) || compareCodePoints(a.id, b.id))
    .map(({ id, name }) => {
      const capability = own.get(id);
      const entry = capability === undefined ? undefined : entryOf(capability, names);
      const inside = requirements
        .filter((one) => capabilityOf(one) === id)
        .toSorted((a, b) => positionOf(a) - positionOf(b) || compareCodePoints(a.id, b.id));
      return {
        key: id,
        name,
        ...(entry === undefined ? {} : { entry }),
        requirements: entries(inside, names),
      };
    });
}

/** How an item is named where another one refers to it; ids are never shown. */
function namesOf(living: ReadonlyMap<DocId, DocItem>, touched: readonly Touched[]): Names {
  const after = new Map(touched.flatMap((one) => (one.after ? [[one.id, one.after]] : [])));
  return (id, kind) => {
    const item = after.get(id) ?? living.get(id);
    return item === undefined ? `a ${kind}` : titleOf(item);
  };
}

/** The entries of a delta over the living items it was written against. */
export function specChanges(living: readonly DocItem[], ops: readonly DeltaOp[]): SpecChanges {
  const items = new Map(living.map((item) => [item.id, item]));
  const touched = touchedBy(items, ops);
  const names = namesOf(items, touched);
  const others = OTHER_KINDS.flatMap((kind) =>
    entries(
      touched
        .filter((one) => kindOf(one) === kind)
        .toSorted((a, b) => a.seq - b.seq || compareCodePoints(a.id, b.id)),
      names,
    ),
  );
  return { capabilities: groups(touched, names), others };
}
