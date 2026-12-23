import type { LabelledReference, RelatedItem } from "./types.ts";

export type Keyed<T> = Readonly<{ key: string; item: T }>;

/** The items with a key made of their name; one whose name was listed before gets its own. */
export function keyed<T>(items: readonly T[], nameOf: (item: T) => string): readonly Keyed<T>[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const name = nameOf(item);
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return { key: `${count}#${name}`, item };
  });
}

const referenceName = ({ ref, label }: LabelledReference): string => ref ?? label;

/** The references with a key that stays theirs when others are added. */
export const keyedReferences = (
  items: readonly LabelledReference[],
): readonly Keyed<LabelledReference>[] => keyed(items, referenceName);

/** The related items with a key that stays theirs when others are added. */
export const keyedItems = (items: readonly RelatedItem[]): readonly Keyed<RelatedItem>[] =>
  keyed(items, (item) =>
    item.kind === "dialog" ? `${item.ref.kind}:${item.ref.id}` : referenceName(item),
  );
