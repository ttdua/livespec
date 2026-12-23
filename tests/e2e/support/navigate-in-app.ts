import type { WebScreen } from "@e2e-dev/web";
import { whenHydrated } from "./remote-bridge.ts";

/** Client-side navigation through kit's own anchor handling, so history grows like a user click. */
export async function navigateInApp(screen: WebScreen, href: string): Promise<void> {
  await whenHydrated(screen);
  await screen.evaluate((target: string) => {
    const anchor = document.createElement("a");
    anchor.href = target;
    anchor.textContent = "e2e-nav";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    return null;
  }, href);
}
