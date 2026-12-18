/** The status word then its reasons joined by ` · `; a part equal to an earlier one is dropped. */
export function statusText(row: Readonly<{ status: string; reasons: readonly string[] }>): string {
  const parts: string[] = [];
  for (const part of [row.status, ...row.reasons]) {
    if (part !== "" && !parts.includes(part)) parts.push(part);
  }
  return parts.join(" · ");
}
