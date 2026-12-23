/** What the wait needs of a queued Input; the classes are those of `@livespec/inputs`. */
type QueuedInput = {
  readonly class: "instruction" | "answer" | "signal" | "notice";
  readonly position: number;
};

/**
 * Whether a session that waits after an interrupt at position `holdAfter` still waits: only an
 * `instruction` or `answer` stored after the interrupt ends the wait.
 */
export function heldInputs(holdAfter: number | null, queued: readonly QueuedInput[]): boolean {
  if (holdAfter === null) return false;
  return !queued.some(
    (i) => (i.class === "instruction" || i.class === "answer") && i.position > holdAfter,
  );
}
