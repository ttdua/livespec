import type { Component } from "svelte";
import type { ItemView } from "./domain.ts";

export type MainPanelProps = { item: ItemView; stale: boolean; dialogKey: string };

/** A kind of item that can be shown in a dialog; registered once at startup. */
export interface DialogKind {
  readonly kind: string;
  /** Related groups in display order; `id` keys `ItemView.related`. */
  readonly groups: readonly { id: string; label: string }[];
  readonly Main: Component<MainPanelProps>;
  /** Extra panel rendered above the related groups, for kinds with their own related content. */
  readonly Related?: Component<MainPanelProps>;
}
