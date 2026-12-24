import type { DialogRef } from "./dialog-ref.ts";

export type RelatedRow = Readonly<{ ref: DialogRef; kind: string; title: string; state: string }>;

export type ItemView<B = unknown> = Readonly<{
  ref: DialogRef;
  title: string;
  version: string;
  /** Version number of the item, for a reference to it; absent when the kind has none. */
  itemVersion?: number;
  related: Readonly<Record<string, readonly RelatedRow[]>>;
  body: B;
}>;
