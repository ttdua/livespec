/** `YYYY-MM-DD HH:mm` in UTC; deterministic, so server and client render the same text. */
export function messageTime(at: string): string {
  return at.slice(0, 16).replace("T", " ");
}
