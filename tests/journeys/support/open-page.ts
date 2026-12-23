import type { WebScreen } from "@e2e-dev/web";
import { whenLoaded } from "../../../e2e/pending.ts";

/**
 * Opens `path` and resolves once the page has loaded (`whenLoaded`), so the next step or fixture
 * call acts on a loaded page and a recording does not take the page load for an effect of the step.
 */
export async function openPage(screen: WebScreen, path: string): Promise<void> {
  await screen.navigate(path);
  await whenLoaded(screen);
}
