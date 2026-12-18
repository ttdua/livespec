import { parseId } from "@livespec/contracts";
import { formatReference, type Reference } from "@livespec/references";
import type { DialogRef } from "#lib/features/dialogs/domain.ts";
import { dialogKind } from "#lib/features/dialogs/index.ts";
import {
  chipView,
  forgeChipView,
  forgeNumber,
  type ChipView,
  type ForgeChipView,
} from "../domain/chip-view.ts";
import { dialogOf } from "../domain/dialog-of.ts";
import { resolveForgeItem, resolveRef } from "../remote/references.remote.ts";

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
}

/** The getters `livespec` and `forge` each read `input()` and queue a batch call: the component must read each once per render. */
export function useReferenceChip(input: () => ChipInput): ReferenceChipView {
  const dialog = (): DialogRef | undefined => {
    const { projectId, reference } = input();
    const id = parseId("project", projectId);
    if (!id.ok) return undefined;
    return dialogOf(reference, id.value, (kind) => dialogKind(kind) !== undefined);
  };
  return {
    get livespec() {
      const { projectId, label, reference, trackVersion } = input();
      const target = dialog();
      return resolveRef({ projectId, ref: formatReference(reference) }).then((view) =>
        chipView(label, view, target !== undefined, trackVersion ?? true),
      );
    },
    get forge() {
      const { projectId, label, reference } = input();
      const kind = reference.kind === "pull-request" ? "pull-request" : "issue";
      const number = forgeNumber(reference.id);
      if (number === undefined)
        return Promise.resolve(forgeChipView(label, undefined, reference.id, kind));
      return resolveForgeItem({ projectId, kind, number }).then((view) =>
        forgeChipView(label, view, String(number), kind),
      );
    },
    get dialog() {
      return dialog();
    },
  };
}
