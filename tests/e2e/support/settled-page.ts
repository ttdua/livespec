import type { WebScreen } from "@e2e-dev/web";
import { whenLoaded } from "../../../e2e/pending.ts";

/**
 * Opens `path` and resolves once the page has loaded (`whenLoaded`), so that a following agent step
 * does not record the page load as its effect. Wait for the content the step needs as well: a
 * placeholder may not have appeared yet.
 */
export async function openSettled(screen: WebScreen, path: string): Promise<void> {
  await screen.navigate(path);
  await whenLoaded(screen);
}
