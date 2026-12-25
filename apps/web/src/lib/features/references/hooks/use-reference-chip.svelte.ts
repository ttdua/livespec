import { parseId } from "@livespec/contracts";
import { forgeItemOf, formatReference, type Reference } from "@livespec/references";
import type { DialogRef } from "#lib/features/dialogs/domain.ts";
import { dialogKind } from "#lib/features/dialogs/index.ts";
import { chipView, forgeChipView, type ChipView, type ForgeChipView } from "../domain/chip-view.ts";
import { dialogOf } from "../domain/dialog-of.ts";
import { resolveForgeItem, resolveRef } from "../remote/references.remote.ts";
import { pageForgeRefresher } from "./page-forge-refresher.svelte.ts";

export type ChipInput = {
  projectId: string;
  label: string;
  reference: Reference;
  /** `false` for a chip the app builds itself: it has no stored version to differ from. */
  trackVersion?: boolean;
};

export interface ReferenceChipView {
  /** A livespec chip, batched with every other chip of the render. */
  readonly livespec: Promise<ChipView>;
  /** A forge chip, batched with every other forge chip of the render. */
  readonly forge: Promise<ForgeChipView>;
  /** The dialog the chip opens, when its kind is registered. */
  readonly dialog: DialogRef | undefined;
  /** Call when the forge link is opened: the item is read again when the user returns. */
  openedForge(): void;
}

/**
 * The getters `livespec` and `forge` each read `input()` and queue a batch call: the component
 * must read each once per render. Keeps a forge item current while the component is mounted.
 */
export function useReferenceChip(input: () => ChipInput): ReferenceChipView {
  const dialog = (): DialogRef | undefined => {
    const { projectId, reference } = input();
    const id = parseId("project", projectId);
    if (!id.ok) return undefined;
    return dialogOf(reference, id.value, (kind) => dialogKind(kind) !== undefined);
  };
  const forgeArg = () => {
    const { projectId, reference } = input();
    const item = forgeItemOf(reference);
    return item === undefined ? undefined : { projectId, ...item };
  };
  $effect(() => {
    const item = forgeArg();
    return item === undefined ? undefined : pageForgeRefresher().show(item);
  });
  $effect(() => {
    const item = forgeArg();
    if (item === undefined) return;
    const view = resolveForgeItem(item).current;
    if (view !== undefined) pageForgeRefresher().resolved(item, view.due);
  });
  return {
    get livespec() {
      const { projectId, label, reference, trackVersion } = input();
      const target = dialog();
      return resolveRef({ projectId, ref: formatReference(reference) }).then((view) =>
        chipView(label, view, target !== undefined, trackVersion ?? true),
      );
    },
    get forge() {
      const { label, reference } = input();
      const item = forgeArg();
      if (item === undefined) {
        const kind = reference.kind === "pull-request" ? "pull-request" : "issue";
        return Promise.resolve(forgeChipView(label, undefined, reference.id, kind));
      }
      return resolveForgeItem(item).then((view) =>
        forgeChipView(label, view, String(item.number), item.kind),
      );
    },
    get dialog() {
      return dialog();
    },
    openedForge() {
      const item = forgeArg();
      if (item !== undefined) pageForgeRefresher().opened(item);
    },
  };
}
