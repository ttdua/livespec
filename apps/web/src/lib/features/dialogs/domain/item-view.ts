import type { DialogRef } from "./dialog-ref.ts";

export type RelatedRow = Readonly<{ ref: DialogRef; kind: string; title: string; state: string }>;

export type ItemView<B = unknown> = Readonly<{
  ref: DialogRef;
  title: string;
  version: string;
  related: Readonly<Record<string, readonly RelatedRow[]>>;
  body: B;
}>;
