import type { Reference } from "@livespec/references";

export type ForgeItem = Readonly<{ kind: "issue" | "pull-request"; number: number }>;

const SAFE_POSITIVE_INTEGER = /^[1-9]\d{0,8}$/;

/** The issues and pull requests the references name, once per kind and number, in order. */
export function forgeItemsOf(references: readonly Reference[]): readonly ForgeItem[] {
  const items = new Map<string, ForgeItem>();
  for (const { kind, id } of references) {
    if ((kind !== "issue" && kind !== "pull-request") || !SAFE_POSITIVE_INTEGER.test(id)) continue;
    items.set(`${kind}/${id}`, { kind, number: Number(id) });
  }
  return [...items.values()];
}
