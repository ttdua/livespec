import type { RelatedItem } from "./types.ts";

export type KeyedItem = Readonly<{ key: string; item: RelatedItem }>;

const nameOf = (item: RelatedItem): string =>
  item.kind === "dialog" ? `${item.ref.kind}:${item.ref.id}` : (item.ref ?? item.label);

/** The items with a key that stays theirs when others are added; one listed again gets its own. */
export function keyedItems(items: readonly RelatedItem[]): readonly KeyedItem[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const name = nameOf(item);
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return { key: count === 1 ? name : `${name}#${count}`, item };
  });
}
