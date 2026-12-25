import { forgeItemOf, type ForgeItemRef, type Reference } from "@livespec/references";

/** The issues and pull requests the references name, once per kind and number, in order. */
export function forgeItemsOf(references: readonly Reference[]): readonly ForgeItemRef[] {
  const items = new Map<string, ForgeItemRef>();
  for (const reference of references) {
    const item = forgeItemOf(reference);
    if (item !== undefined) items.set(`${item.kind}/${item.number}`, item);
  }
  return [...items.values()];
}
