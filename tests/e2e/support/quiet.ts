import { test, type Page } from "@playwright/test";

/**
 * Waits `ms` for a negative check: a test that asserts nothing more happens
 * needs a window in which a violation could show up. `reason` states what the
 * window proves; it is shown as the Playwright step title. This is the only
 * place under `tests/e2e` and `tests/journeys` that may call `waitForTimeout`.
 */
export async function quietFor(page: Page, ms: number, reason: string): Promise<void> {
  await test.step(`quiet ${ms} ms: ${reason}`, () => page.waitForTimeout(ms));
}
