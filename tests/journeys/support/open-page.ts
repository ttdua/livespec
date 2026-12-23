import type { WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";

/**
 * Pending placeholders of the app: `Loading…` and its variants, `Searching…`,
 * `Looking for accounts…` and a bare `…`.
 */
export const PENDING = /^(Loading(?! older messages)\b.*|Searching|Looking for accounts)?…$/;

/**
 * Opens `path` and resolves once the app has hydrated and shows no pending placeholder, so the next
 * step or fixture call acts on a loaded page and a recording does not take the page load for an
 * effect of the step. `Loading older messages…` is not waited for: the chat shows it for as long as
 * older pages exist. Error pages render inside the root layout, so they are marked too.
 */
export async function openPage(screen: WebScreen, path: string): Promise<void> {
  await screen.navigate(path);
  await screen.locator("html[data-hydrated]").waitFor({ state: "attached" });
  await expect(screen.getByText(PENDING)).toHaveCount(0);
}
