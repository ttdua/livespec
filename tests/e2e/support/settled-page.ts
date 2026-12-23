import type { WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { PENDING } from "../../journeys/support/open-page.ts";
import { whenHydrated } from "./remote-bridge.ts";

/**
 * Opens `path` and resolves once the app has hydrated and shows no pending placeholder, so that a
 * following agent step does not record the page load as its effect. Wait for the content the step
 * needs as well: a placeholder may not have appeared yet.
 */
export async function openSettled(screen: WebScreen, path: string): Promise<void> {
  await screen.navigate(path);
  await whenSettled(screen);
}

/** The wait of `openSettled` alone, for a page opened another way, such as by a reload. */
export async function whenSettled(screen: WebScreen): Promise<void> {
  await whenHydrated(screen);
  await expect(screen.getByText(PENDING)).toHaveCount(0);
}
