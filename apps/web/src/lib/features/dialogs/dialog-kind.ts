import type { Component } from "svelte";
import type { ItemView } from "./domain.ts";

export type MainPanelProps = { item: ItemView; stale: boolean; dialogKey: string };

/** A kind of item that can be shown in a dialog; registered once at startup. */
export interface DialogKind {
  readonly kind: string;
  /** Related groups in display order; `id` keys `ItemView.related`. */
  readonly groups: readonly { id: string; label: string }[];
  readonly Main: Component<MainPanelProps>;
  /** Own related panel, shown instead of the related groups. */
  readonly Related?: Component<MainPanelProps>;
  /** `Main` scrolls itself and fills the panel (no padding or scroll area around it); the chat's composer stays in view. */
  readonly fill?: boolean;
}
