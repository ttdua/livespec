import type { WebScreen } from "@e2e-dev/web";

/**
 * Opens `path` and resolves once the app has hydrated, so the next step or fixture call acts on a
 * live page. Error pages render inside the root layout, so they are marked too.
 */
export async function openPage(screen: WebScreen, path: string): Promise<void> {
  await screen.navigate(path);
  await screen.locator("html[data-hydrated]").waitFor({ state: "attached" });
}
