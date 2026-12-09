export const MASK = "***";

export function maskSecrets(text: string, values: readonly string[]): string {
  const ordered = values.filter((v) => v !== "").toSorted((a, b) => b.length - a.length);
  if (ordered.length === 0) return text;
  const pattern = new RegExp(
    ordered.map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"),
    "g",
  );
  return text.replace(pattern, MASK);
}
