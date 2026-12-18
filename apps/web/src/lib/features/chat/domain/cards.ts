import { parseReference, type Reference } from "@livespec/references";
import type { RelatedView } from "./views.ts";

export type ChangeCard = {
  readonly name: string;
  readonly state: string;
  readonly statusLine?: string;
  readonly waiting?: string;
};

/** The Change card of a change id; `undefined` when the change is not in the related read. */
export function changeCardView(id: string, related: RelatedView): ChangeCard | undefined {
  const change = Object.hasOwn(related.changes, id) ? related.changes[id] : undefined;
  if (change === undefined) return undefined;
  return {
    name: change.name,
    state: change.state,
    ...(change.closed || change.statusLine === "" ? {} : { statusLine: change.statusLine }),
    ...(change.closed || change.waiting === 0 ? {} : { waiting: `${change.waiting} waiting` }),
  };
}

export type CardKind = "change" | "request" | "forge" | "chip";

/** Which widget card shows a reference; kinds without a card render as a chip. */
export function cardKind(reference: Reference): CardKind {
  if (reference.kind === "change" || reference.kind === "request") return reference.kind;
  return reference.kind === "issue" || reference.kind === "pull-request" ? "forge" : "chip";
}

/** The references of a message's widgets; one that does not parse is dropped. */
export function widgetReferences(widgets: readonly string[]): readonly Reference[] {
  return widgets.flatMap((text) => {
    const parsed = parseReference(text);
    return parsed.ok ? [parsed.value] : [];
  });
}
