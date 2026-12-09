export const MASK = "***";

export function maskSecrets(text: string, values: readonly string[]): string {
  const ordered = values.filter((v) => v !== "").toSorted((a, b) => b.length - a.length);
  return ordered.reduce((out, value) => out.replaceAll(value, MASK), text);
}
