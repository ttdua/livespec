import type { ChangeId, DocId, ProjectId } from "@livespec/contracts";
import {
  compareCodePoints,
  type DocItem,
  type DocKind,
  type ItemVersion,
} from "@livespec/durable-docs";
import type { ItemView, RelatedRow } from "#lib/features/dialogs/domain.ts";
import {
  SPEC_KINDS,
  docKindOf,
  formatSpecDialogId,
  historyEntries,
  type Badge,
  type SpecItemBody,
  type SpecKind,
} from "../domain.ts";
import { digestOf } from "./digest.ts";

export type Badges = ReadonlyMap<DocId, readonly Badge[]>;

export type ItemContext = Readonly<{
  projectId: ProjectId;
  living: readonly DocItem[];
  badges: Badges;
  names: ReadonlyMap<ChangeId, string>;
}>;

const specKinds = new Map<DocKind, SpecKind>(SPEC_KINDS.map((k) => [docKindOf[k], k]));

function specKindOf(kind: DocKind): SpecKind {
  const found = specKinds.get(kind);
  if (found === undefined) throw new Error(`no spec kind for ${kind}`);
  return found;
}

/** Compile-time exhaustiveness check for `DocItem` switches. */
function unreachable(item: never): never {
  throw new Error(`unhandled doc item: ${JSON.stringify(item)}`);
}

export function itemTitle(item: DocItem): string {
  switch (item.kind) {
    case "capability":
      return item.content.name;
    case "requirement":
      return item.content.name;
    case "product":
      return "Product";
    case "constraints":
      return "Constraints";
    case "glossary-term":
      return item.content.term;
    case "decision":
      return `${item.content.number}. ${item.content.title}`;
    default:
      return unreachable(item);
  }
}

function requirementsOf(capabilityId: DocId, living: readonly DocItem[]) {
  return living
    .filter((i) => i.kind === "requirement" && i.content.capabilityId === capabilityId)
    .toSorted(
      (a, b) =>
        (a.kind === "requirement" ? a.content.position : 0) -
          (b.kind === "requirement" ? b.content.position : 0) || compareCodePoints(a.id, b.id),
    );
}

/** The living items shown in the related groups, by group name (empty groups are omitted). */
function relatedItems(item: DocItem, living: readonly DocItem[]): Record<string, DocItem[]> {
  const byId = new Map(living.map((i) => [i.id, i]));
  const groups: Record<string, DocItem[]> = {};
  if (item.kind === "capability") groups["Requirements"] = requirementsOf(item.id, living);
  if (item.kind === "requirement") {
    const owner = byId.get(item.content.capabilityId);
    if (owner !== undefined) groups["Capability"] = [owner];
  }
  if (item.kind === "decision") {
    groups["Supersedes"] = living
      .filter((i) => i.kind === "decision" && i.content.supersededBy === item.id)
      .toSorted((a, b) => compareCodePoints(a.id, b.id));
    const next =
      item.content.supersededBy === null ? undefined : byId.get(item.content.supersededBy);
    groups["Superseded by"] = next === undefined ? [] : [next];
  }
  return Object.fromEntries(Object.entries(groups).filter(([, items]) => items.length > 0));
}

function stateOf(badges: readonly Badge[]): string {
  return badges.length === 0 ? "living" : badges.map((b) => b.name).join(", ");
}

function relatedRows(
  ctx: ItemContext,
  groups: Record<string, DocItem[]>,
): Record<string, RelatedRow[]> {
  return Object.fromEntries(
    Object.entries(groups).map(([group, items]) => [
      group,
      items.map((i) => ({
        ref: { kind: specKindOf(i.kind), id: formatSpecDialogId(ctx.projectId, i.id) },
        kind: i.kind,
        title: itemTitle(i),
        state: stateOf(ctx.badges.get(i.id) ?? []),
      })),
    ]),
  );
}

/** Ids whose versions make up the item's history: a capability adds its living requirements. */
export function historyIds(item: DocItem, living: readonly DocItem[]): DocId[] {
  if (item.kind !== "capability") return [item.id];
  return [item.id, ...requirementsOf(item.id, living).map((r) => r.id)];
}

/** Changes whenever the item, a related item or any of their badges change (design D8). */
export function itemVersion(
  item: DocItem,
  related: Record<string, DocItem[]>,
  badges: Badges,
): string {
  const shown = [item, ...Object.values(related).flat()];
  const canonical = shown
    .flatMap((i) => [
      `i:${i.id}@${i.version}`,
      ...(badges.get(i.id) ?? []).map((b) => `b:${i.id}|${b.changeId}|${b.name}`),
    ])
    .toSorted(compareCodePoints)
    .join("\n");
  return digestOf(canonical);
}

function bodyOf(
  item: DocItem,
  extras: { badges: readonly Badge[]; history: SpecItemBody["history"] },
): SpecItemBody {
  switch (item.kind) {
    case "capability":
      return {
        kind: "capability",
        purpose: item.content.purpose,
        paths: item.content.paths,
        ...extras,
      };
    case "requirement":
      return {
        kind: "requirement",
        text: item.content.text,
        scenarios: item.content.scenarios,
        ...extras,
      };
    case "product":
      return { kind: "product", text: item.content.text, ...extras };
    case "constraints":
      return { kind: "constraints", text: item.content.text, ...extras };
    case "glossary-term":
      return { kind: "glossary-term", definition: item.content.definition, ...extras };
    case "decision":
      return {
        kind: "decision",
        number: item.content.number,
        title: item.content.title,
        body: item.content.body,
        status: item.content.status,
        ...extras,
      };
    default:
      return unreachable(item);
  }
}

/** The dialog view of one living item, with its history already read. */
export function assembleItem(
  ctx: ItemContext,
  item: DocItem,
  versions: readonly ItemVersion[],
): ItemView<SpecItemBody> {
  const related = relatedItems(item, ctx.living);
  const titles = new Map(ctx.living.map((i) => [i.id, itemTitle(i)]));
  return {
    ref: { kind: specKindOf(item.kind), id: formatSpecDialogId(ctx.projectId, item.id) },
    title: itemTitle(item),
    version: itemVersion(item, related, ctx.badges),
    related: relatedRows(ctx, related),
    body: bodyOf(item, {
      badges: ctx.badges.get(item.id) ?? [],
      history: historyEntries(versions, titles, ctx.names),
    }),
  };
}
