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
