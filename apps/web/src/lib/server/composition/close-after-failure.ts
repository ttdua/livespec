/** One named clean-up step; it fails by throwing or by rejecting. */
export type CloseStep = { readonly name: string; run(): unknown };

/**
 * Runs the clean-up steps one after another, in order. A step that fails is reported as the line
 * `livespec: clean-up failed: <name>: <error message>` and does not stop the others. Never rejects,
 * so the caller's own result or error stands.
 */
export async function closeAfterFailure(
  report: (message: string) => void,
  steps: readonly CloseStep[],
): Promise<void> {
  for (const step of steps) {
    try {
      await step.run();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      report(`livespec: clean-up failed: ${step.name}: ${reason}`);
    }
  }
}
