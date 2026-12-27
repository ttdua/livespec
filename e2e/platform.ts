import type { WebContext } from "@e2e-dev/web";

/**
 * The shortcut modifier is `Ctrl` off macOS: fix the platform so a replay does not depend on the
 * host. This `context.addInitScript` platform pin is owner-approved, as `screen.evaluate` in
 * `tests/journeys/support/seed.ts` is: it is setup, not a UI operation.
 */
export async function fixPlatform(context: WebContext): Promise<void> {
  await context.addInitScript(() =>
    Object.defineProperty(navigator, "platform", { get: () => "Linux x86_64" }),
  );
}
