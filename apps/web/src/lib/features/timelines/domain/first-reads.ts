/** A query as far as its first answer goes. */
export type FirstRead = Readonly<{ ready: boolean; error: unknown }>;

/**
 * The subject whose content is shown: `subject` once each of its first reads has arrived or failed,
 * and from then on, so a later read hides nothing. `shown` is the result of the previous call.
 */
export function shownSubject(
  shown: string | undefined,
  subject: string,
  reads: readonly FirstRead[],
): string | undefined {
  if (shown === subject) return shown;
  const settled = reads.every(({ ready, error }) => ready || error !== undefined);
  return settled ? subject : shown;
}
