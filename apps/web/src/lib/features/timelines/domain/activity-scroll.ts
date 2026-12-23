/**
 * Where the activity scrolls when its rows change: to the newest row, holding the rows in view
 * (`keep`), or not at all.
 */
export function activityScroll({
  opened,
  atEnd,
  prepended,
}: Readonly<{
  /** Rows were shown before this change. */
  opened: boolean;
  atEnd: boolean;
  /** Older rows were added above. */
  prepended: boolean;
}>): "end" | "keep" | "stay" {
  if (!opened) return "end";
  if (prepended) return "keep";
  return atEnd ? "end" : "stay";
}
