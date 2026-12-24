import { test } from "@e2e-dev/web";

/**
 * Waits `ms` for a negative check: a test that asserts nothing more happens needs a window in which
 * a violation could show up. `reason` states what the window proves; it is shown in the step title.
 * This is the only place under `tests/e2e` and `tests/journeys` that may wait on a timer.
 */
export async function quietFor(ms: number, reason: string): Promise<void> {
  await test.step(`quiet ${ms} ms: ${reason}`, () => new Promise((done) => setTimeout(done, ms)));
}
