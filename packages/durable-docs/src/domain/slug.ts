/** Lower-case ASCII slug for a decision title; never empty (falls back to `decision`). */
export function slugify(title: string): string {
  const slug = title
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "");
  return slug === "" ? "decision" : slug;
}
