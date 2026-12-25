import { forgeItemOf, parseReference, type Reference } from "@livespec/references";
import { forgeChipOf } from "./composer.ts";

/** A result of the reference search, as the remote returns it. */
export type RefHit = {
  readonly kind: string;
  readonly title: string;
  readonly path: string;
  readonly state: string;
  readonly reference: string;
};

export type ForgeHit = {
  readonly number: number;
  readonly kind: "issue" | "pull-request";
  readonly title: string;
  readonly state: string;
};

/** One row of the mention picker and the chip it becomes. */
export type PickerItem = {
  readonly key: string;
  /** `kind` for `@` results; `issue` or `PR` for `#` results. */
  readonly kind: string;
  /** `path` for `@` results; `#<number>` for `#` results. */
  readonly detail: string;
  readonly title: string;
  readonly state: string;
  readonly chipLabel: string;
  readonly reference: Reference;
};

/**
 * The picker rows of reference search hits; a hit whose reference does not parse is dropped. An
 * issue or pull request becomes the chip the `#` picker makes.
 */
export function refItems(hits: readonly RefHit[]): readonly PickerItem[] {
  return hits.flatMap((hit) => {
    const parsed = parseReference(hit.reference);
    if (!parsed.ok) return [];
    const item = forgeItemOf(parsed.value);
    const chip =
      item === undefined
        ? { label: hit.title, ref: parsed.value }
        : forgeChipOf({ ...item, title: hit.title });
    return [
      {
        key: hit.reference,
        kind: hit.kind,
        detail: hit.path,
        title: hit.title,
        state: hit.state,
        chipLabel: chip.label,
        reference: chip.ref,
      },
    ];
  });
}

export function forgeItems(hits: readonly ForgeHit[]): readonly PickerItem[] {
  return hits.map((hit) => {
    const { label, ref } = forgeChipOf(hit);
    return {
      key: `${hit.kind}/${hit.number}`,
      kind: hit.kind === "issue" ? "issue" : "PR",
      detail: `#${hit.number}`,
      title: hit.title,
      state: hit.state,
      chipLabel: label,
      reference: ref,
    };
  });
}

export const FORGE_NOT_CONNECTED = "Forge not connected";
export const FORGE_UNAVAILABLE = "Forge unavailable";
