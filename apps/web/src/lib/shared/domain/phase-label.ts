/** Title-cases the parts of a phase id split on `-` and `_`: `review-1` is `Review 1`. */
export function phaseLabel(id: string): string {
  const parts = id.split(/[-_]+/).filter((part) => part !== "");
  if (parts.length === 0) return id;
  return parts.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
}
