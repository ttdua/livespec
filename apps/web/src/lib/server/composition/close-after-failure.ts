/** One named clean-up step; it fails by throwing or by rejecting. */
export type CloseStep = { readonly name: string; run(): unknown };

/** The error's message and, for an `AggregateError`, those of the errors inside it, on one line. */
function reasonOf(error: unknown): string {
  const message = (error instanceof Error ? error.message : String(error)).replace(/[\r\n]+/g, " ");
  if (!(error instanceof AggregateError) || error.errors.length === 0) return message;
  return `${message}: ${error.errors.map(reasonOf).join("; ")}`;
}

/**
 * Runs the clean-up steps one after another, in order. A step that fails is reported as the line
 * `livespec: clean-up failed: <name>: <error message>` and does not stop the others. For an
 * `AggregateError` the messages of the errors inside it follow, at every depth:
 * `<error message>: <cause>; <cause>`. Line breaks inside messages become spaces. Never rejects, so
 * the caller's own result or error stands.
 */
export async function closeAfterFailure(
  report: (message: string) => void,
  steps: readonly CloseStep[],
): Promise<void> {
  for (const step of steps) {
    try {
      await step.run();
    } catch (error) {
      report(`livespec: clean-up failed: ${step.name}: ${reasonOf(error)}`);
    }
  }
}
