import type { WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";

/**
 * Pending placeholders of the app: `Loading…` and its variants, `Searching…`,
 * `Looking for accounts…` and a bare `…`.
 */
export const PENDING = /^(Loading(?! older messages)\b.*|Searching|Looking for accounts)?…$/;

/** Waits until the root layout has hydrated: a navigation resolves before that. */
export async function whenHydrated(screen: WebScreen): Promise<void> {
  await screen.locator("html[data-hydrated]").waitFor({ state: "attached" });
}

/**
 * Resolves once the app has hydrated and shows no pending placeholder. `Loading older messages…` is
 * not waited for: the chat shows it for as long as older pages exist. Error pages render inside the
 * root layout, so they are marked too.
 */
export async function whenLoaded(screen: WebScreen): Promise<void> {
  await whenHydrated(screen);
  await expect(screen.getByText(PENDING)).toHaveCount(0);
}
